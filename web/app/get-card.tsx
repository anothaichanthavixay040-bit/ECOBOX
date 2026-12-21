"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** One tap, no form: the card is a random code, nothing personal is asked. */
export default function GetCard() {
  const router = useRouter();
  const [state, setState] = useState<"" | "busy" | "error">("");
  async function create() {
    setState("busy");
    const r = await fetch("/api/users", { method: "POST" }).catch(() => null);
    if (!r?.ok) return setState("error");
    router.push(`/card/${(await r.json()).code}`);
  }
  return (
    <>
      <button className="cta" onClick={create} disabled={state === "busy"}>
        ຮັບບັດຄະແນນ<span className="en">Get a points card</span>
      </button>
      {state === "error" && (
        <p role="alert" className="note">ສ້າງບັດບໍ່ໄດ້ ລອງໃໝ່ອີກຄັ້ງ<span className="en">Could not create a card. Try again in a minute.</span></p>
      )}
    </>
  );
}
