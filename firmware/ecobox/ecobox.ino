// ECOBOX station firmware — ESP32 (Arduino core). DEVELOPMENT DRAFT, not yet compiled on hardware.
//
// Libraries (Arduino Library Manager): "HX711" by Bogdan Necula, "LiquidCrystal I2C" by Frank de Brabander.
// Hardware per compartment: load cell + HX711, HC-SR04 ultrasonic (ECHO through a 5V->3.3V divider!), one button.
// Display: 16x2 LCD with I2C backpack on SDA 21 / SCL 22.
//
// Flow: (optional) scan points card -> press material button -> deposit -> weight delta is measured
//       -> event queued -> POST /api/collections. No card scanned = guest deposit.
// Every 60 s the station also posts weight + fill level per compartment (POST /api/machines/readings).
//
// CALIBRATION: hold button 1 while powering on -> raw HX711 values + distances stream to Serial (115200).
//   OFFSET = raw with the compartment empty; SCALE = (raw with known weight - OFFSET) / known kg.
//   EMPTY_CM / FULL_CM = ultrasonic distance with the compartment empty / at the "full" line.

#include <WiFi.h>
#include <HTTPClient.h>
#include <HX711.h>
#include <LiquidCrystal_I2C.h>
#include <time.h>
#include "secrets.h"  // copy secrets.example.h -> secrets.h

const char* MATERIAL[2] = {"aluminium_can", "plastic_bottle"};
const char* LABEL[2]    = {"Aluminium can", "Plastic bottle"};

// ---- pins ----
const int HX_DOUT[2] = {34, 35};   // input-only pins are fine for DOUT
const int HX_SCK[2]  = {25, 26};
const int US_TRIG[2] = {4, 16};
const int US_ECHO[2] = {18, 19};   // via voltage divider
const int BUTTON[2]  = {32, 33};   // to GND, internal pull-up
// QR scanner: any UART module that sends the scanned text + CR/LF (e.g. GM65 / GM861 at 9600 8N1).
// ponytail: scanner model is still an open decision (handover §18); only its TX -> our RX is wired.
const int QR_RX = 39;                  // input-only pin is fine for RX

// ---- calibration knobs (measure on the real rig; these are placeholders) ----
long  OFFSET[2]   = {0, 0};
float SCALE[2]    = {21000.0, 21000.0};  // raw units per kg
float EMPTY_CM[2] = {60, 40};
float FULL_CM[2]  = {10, 8};

const float MIN_DEPOSIT_KG   = 0.008;  // below this = noise / nothing. An empty can is ~13 g, a small PET bottle ~10 g: check on the real load cell
const float STABLE_KG        = 0.005;  // two reads within this = settled (kept under MIN_DEPOSIT_KG)
const int   FULL_BLOCK       = 95;     // % fill that refuses new deposits
const unsigned long DEPOSIT_TIMEOUT_MS = 60000;
const unsigned long READINGS_EVERY_MS  = 60000;
const unsigned long RETRY_EVERY_MS     = 10000;
const unsigned long CARD_SESSION_MS    = 120000; // a scanned card stays on this long after the last scan/deposit

HX711 scale[2];
LiquidCrystal_I2C lcd(0x27, 16, 2);

// ponytail: offline queue lives in RAM, lost on power cycle; move to LittleFS/Preferences before a public pilot.
struct Event { char id[37]; char at[21]; int material; float kg; char user[32]; };
Event queue[20];
int queued = 0;

int fillPct[2] = {0, 0};
bool closedByStaff[2] = {false, false};  // from the readings reply, refreshed every 60 s
// Deposits that didn't happen, per slot, since the last readings post (collection reliability).
enum Fail { FULL, CLOSED, NOTHING, LOST };
const char* FAIL_NAME[4] = {"full", "closed", "nothing", "lost"};
uint16_t failed[2][4] = {};
char card[32] = "";  // points-card code from the last scan, "" = guest
unsigned long cardUntil = 0;

// ------------------------------------------------------------------ helpers
void show(const char* l1, const char* l2 = "") {
  lcd.clear(); lcd.setCursor(0, 0); lcd.print(l1); lcd.setCursor(0, 1); lcd.print(l2);
}

float weightKg(int i, int samples = 5) {
  return (scale[i].read_average(samples) - OFFSET[i]) / SCALE[i];
}

float distanceCm(int i) {
  float best[3];
  for (int k = 0; k < 3; k++) {  // median of 3, soft materials give noisy echoes
    digitalWrite(US_TRIG[i], LOW); delayMicroseconds(2);
    digitalWrite(US_TRIG[i], HIGH); delayMicroseconds(10);
    digitalWrite(US_TRIG[i], LOW);
    unsigned long us = pulseIn(US_ECHO[i], HIGH, 30000);
    best[k] = us ? us / 58.0 : -1;
    delay(30);
  }
  if (best[0] > best[1]) std::swap(best[0], best[1]);
  if (best[1] > best[2]) std::swap(best[1], best[2]);
  if (best[0] > best[1]) std::swap(best[0], best[1]);
  return best[1];
}

int fillLevel(int i) {
  float d = distanceCm(i);
  if (d < 0) return fillPct[i];  // no echo: keep last known value
  float pct = (EMPTY_CM[i] - d) / (EMPTY_CM[i] - FULL_CM[i]) * 100;
  return constrain((int)pct, 0, 100);
}

void uuid4(char* out) {
  uint8_t b[16];
  for (int i = 0; i < 16; i += 4) { uint32_t r = esp_random(); memcpy(b + i, &r, 4); }
  b[6] = (b[6] & 0x0F) | 0x40; b[8] = (b[8] & 0x3F) | 0x80;
  sprintf(out, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
          b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
}

void nowIso(char* out) {  // UTC; empty if NTP hasn't synced (server then uses its own clock)
  time_t t = time(nullptr);
  if (t < 1700000000) { out[0] = 0; return; }
  strftime(out, 21, "%Y-%m-%dT%H:%M:%SZ", gmtime(&t));
}

int post(const char* path, const String& body, String* reply = nullptr) {
  if (WiFi.status() != WL_CONNECTED) return -1;
  HTTPClient http;
  http.begin(String(API_BASE) + path);  // ponytail: plain HTTP for LAN dev; switch to HTTPS + CA cert before deployment
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Accept", "application/json");
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  http.setTimeout(5000);
  int code = http.POST(body);
  if (reply && code > 0) *reply = http.getString();
  if (code >= 400) Serial.printf("POST %s -> %d %s\n", path, code, http.getString().c_str());
  http.end();
  return code;
}

// ------------------------------------------------------------------ sync
void flushQueue() {
  while (queued > 0) {
    Event& e = queue[0];
    String body = String("{\"event_id\":\"") + e.id + "\"," +
                  (e.at[0] ? String("\"collected_at\":\"") + e.at + "\"," : String("")) +
                  (e.user[0] ? String("\"user_code\":\"") + e.user + "\"," : String("")) +
                  "\"items\":[{\"material\":\"" + MATERIAL[e.material] + "\",\"weight_kg\":" + String(e.kg, 3) + "}]}";
    int code = post("/api/collections", body);
    if (code < 0 || code >= 500 || code == 401 || code == 429) return;  // keep it, retry later
    // 200/201 = stored (or duplicate of a retry); other 4xx = server rejected it, retrying won't help
    memmove(queue, queue + 1, sizeof(Event) * --queued);
  }
}

void sendReadings() {
  String body = "{\"readings\":[";
  for (int i = 0; i < 2; i++) {
    fillPct[i] = fillLevel(i);
    float kg = max(0.0f, weightKg(i, 3));
    body += String(i ? "," : "") + "{\"compartment\":\"" + MATERIAL[i] + "\",\"weight_kg\":" + String(kg, 3) +
            ",\"fill_level\":" + fillPct[i] + ",\"failed\":{";
    for (int f = 0; f < 4; f++) body += String(f ? "," : "") + "\"" + FAIL_NAME[f] + "\":" + failed[i][f];
    body += "}}";
  }
  String reply;
  // Reply is {"ok":true,"closed":["plastic_bottle",...]}: only closed slots are listed.
  if (post("/api/machines/readings", body + "]}", &reply) == 201) {
    memset(failed, 0, sizeof failed);  // counted on the server now
    for (int i = 0; i < 2; i++) closedByStaff[i] = reply.indexOf(String("\"") + MATERIAL[i] + "\"") >= 0;
  }
}

// ------------------------------------------------------------------ deposit flow
void idleScreen() {
  show(queued ? "ECOBOX (sync..)" : card[0] ? "Card on! Select:" : "ECOBOX  select:", "1Can  2Bottle");
}
// The QR holds the card page URL (.../card/<code>); keep only the part after the last '/'.
// Only base64url characters are kept, so the code can go into the JSON body as-is.
void readCard() {
  static char buf[sizeof card]; static int n = 0;
  while (Serial2.available()) {
    char c = Serial2.read();
    if (c == '\r' || c == '\n') {
      if (!n) continue;
      buf[n] = 0; strcpy(card, buf); n = 0;
      cardUntil = millis() + CARD_SESSION_MS;
      show("Card scanned", "Pick a material"); delay(1500); idleScreen();
    } else if (c == '/') n = 0;
    else if ((isalnum(c) || c == '-' || c == '_') && n < (int)sizeof card - 1) buf[n++] = c;
  }
}

void deposit(int m) {
  if (closedByStaff[m]) {
    failed[m][CLOSED]++; show(LABEL[m], "CLOSED - sorry"); delay(3000); return;
  }
  if (fillPct[m] >= FULL_BLOCK) {
    failed[m][FULL]++; show(LABEL[m], "FULL - sorry!"); delay(3000); return;
  }
  float before = weightKg(m);
  show(LABEL[m], "Place it inside");

  unsigned long start = millis();
  float last = before;
  while (millis() - start < DEPOSIT_TIMEOUT_MS) {
    delay(500);
    float w = weightKg(m);
    if (w - before > MIN_DEPOSIT_KG && fabs(w - last) < STABLE_KG) {
      float kg = w - before;
      if (queued < 20) {
        Event& e = queue[queued++];
        uuid4(e.id); nowIso(e.at); e.material = m; e.kg = kg; strcpy(e.user, card);
        if (card[0]) cardUntil = millis() + CARD_SESSION_MS;  // still here: keep the card on
      } else {
        failed[m][LOST]++; Serial.println("Queue full, deposit not recorded");
      }
      char l2[17]; snprintf(l2, sizeof l2, card[0] ? "+pts! %.2f kg" : "Thanks! %.2f kg", kg);
      show(LABEL[m], l2);
      flushQueue();
      delay(3000);
      return;
    }
    last = w;
  }
  failed[m][NOTHING]++; show(LABEL[m], "Nothing detected"); delay(2500);
}

// ------------------------------------------------------------------ setup / loop
void calibrationMode() {
  show("CALIBRATION", "see Serial");
  for (;;) {
    for (int i = 0; i < 2; i++)
      Serial.printf("[%s] raw=%ld  dist=%.1fcm   ", MATERIAL[i], scale[i].read_average(10), distanceCm(i));
    Serial.println();
    delay(500);
  }
}

void setup() {
  Serial.begin(115200);
  lcd.init(); lcd.backlight();
  for (int i = 0; i < 2; i++) {
    scale[i].begin(HX_DOUT[i], HX_SCK[i]);
    pinMode(US_TRIG[i], OUTPUT);
    pinMode(US_ECHO[i], INPUT);
    pinMode(BUTTON[i], INPUT_PULLUP);
  }
  Serial2.begin(9600, SERIAL_8N1, QR_RX, -1);
  if (digitalRead(BUTTON[0]) == LOW) calibrationMode();

  show("ECOBOX", "WiFi...");
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) delay(250);  // keep going offline if no WiFi
  configTime(0, 0, "pool.ntp.org");
  sendReadings();
  idleScreen();
}

void loop() {
  static unsigned long lastReadings = 0, lastRetry = 0;
  readCard();
  if (card[0] && (long)(millis() - cardUntil) > 0) { card[0] = 0; idleScreen(); }  // card session over: back to guest

  for (int m = 0; m < 2; m++) {
    if (digitalRead(BUTTON[m]) == LOW) {
      delay(30);  // debounce
      if (digitalRead(BUTTON[m]) == LOW) { deposit(m); idleScreen(); }
    }
  }
  if (WiFi.status() != WL_CONNECTED && millis() - lastRetry > RETRY_EVERY_MS) WiFi.reconnect();
  if (queued && millis() - lastRetry > RETRY_EVERY_MS) { lastRetry = millis(); flushQueue(); idleScreen(); }
  if (millis() - lastReadings > READINGS_EVERY_MS) { lastReadings = millis(); sendReadings(); }
}
