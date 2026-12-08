import { Suspense } from "react";
import { lookupAirportAddress } from "@/lib/airport/address-lookup";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { locationMapUrl } from "@/lib/booking/map-locations";
import styles from "./airport-address-map.module.css";

function PointMap({ point }: { point: PickupPoint }) {
  const [latitude, longitude] = point;
  const params = new URLSearchParams({
    bbox: [longitude - 0.004, latitude - 0.003, longitude + 0.004, latitude + 0.003].join(","),
    layer: "mapnik",
    marker: point.join(",")
  });
  return <iframe title="Ubicación de la dirección en OpenStreetMap" loading="lazy" allowFullScreen
    referrerPolicy="strict-origin-when-cross-origin" src={`https://www.openstreetmap.org/export/embed.html?${params}`} />;
}

async function AddressPreview({ address }: { address: string }) {
  const match = await lookupAirportAddress(address).catch(() => null);
  if (!match) return null;
  return <>
    <PointMap point={match.point} />
    <p className="muted">Ubicación de referencia según la dirección escrita.</p>
  </>;
}

export function AirportAddressMap({ address, point }: { address: string; point?: PickupPoint | null }) {
  const street = address.trim();
  if (!point && !street) return null;
  const query = street.includes(",") ? street : `${street}, San Martín de los Andes, Neuquén, Argentina`;
  return <div className={styles.map}>
    {point ? <PointMap point={point} /> : (
      <Suspense fallback={null}><AddressPreview address={street} /></Suspense>
    )}
    <a href={locationMapUrl(point ?? query)} target="_blank" rel="noreferrer">
      {point ? "Abrir en OpenStreetMap" : "Buscar dirección en OpenStreetMap"} ↗
    </a>
  </div>;
}
