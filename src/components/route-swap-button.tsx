type Props = {
  label?: string;
  disabled?: boolean;
  onClick: () => void;
};

export function RouteSwapButton({ label = "Invertir origen y destino", disabled, onClick }: Props) {
  return (
    <button type="button" className="trip-search-swap" aria-label={label} title="Invertir" disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 8h11m-3-3 3 3-3 3M18 16H7m3-3-3 3 3 3" />
      </svg>
    </button>
  );
}
