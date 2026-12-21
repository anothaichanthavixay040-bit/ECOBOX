import { Suspense } from "react";
import CardView from "./card-view";

export const metadata = { title: "ECOBOX — ບັດຄະແນນ / Points card" };

// cacheComponents: the URL param is request data, so the client view renders inside Suspense.
export default function CardPage() {
  return <Suspense><CardView /></Suspense>;
}
