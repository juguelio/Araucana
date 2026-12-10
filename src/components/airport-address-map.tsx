import { Suspense } from "react";
import { lookupAirportAddress } from "@/lib/airport/address-lookup";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { locationMapUrl } from "@/lib/booking/map-locations";
import { AirportAddressMapPreview } from "./airport-address-map-preview";
import styles from "./airport-address-map.module.css";

async function AddressPreview({ address }: { address: string }) {
  const match = await lookupAirportAddress(address).catch(() => null);
  if (!match) return null;
  return <>
    <AirportAddressMapPreview point={match.point} />
    <p className="muted">Ubicación de referencia según la dirección escrita.</p>
  </>;
}

export function AirportAddressMap({ address, point }: { address: string; point?: PickupPoint | null }) {
  const street = address.trim();
  if (!point && !street) return null;
  const query = street.includes(",") ? street : `${street}, San Martín de los Andes, Neuquén, Argentina`;
  return <div className={styles.map}>
    {point ? <AirportAddressMapPreview point={point} /> : (
      <Suspense fallback={null}><AddressPreview address={street} /></Suspense>
    )}
    <a href={locationMapUrl(point ?? query)} target="_blank" rel="noreferrer">
      {point ? "Abrir en OpenStreetMap" : "Buscar dirección en OpenStreetMap"} ↗
    </a>
  </div>;
}
