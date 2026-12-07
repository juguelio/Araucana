type BrandMarkProps = {
  className?: string;
  color?: string;
  size?: number;
};

/**
 * La araucaria de la marca, sola, para el marcador del panel. Sale del archivo del logo
 * (`/logo-iso.svg`, recortado del original vectorial) y se pinta con el color que recibe: un
 * `mask` deja el dibujo y el `background: currentColor` le pone el color, así el glifo sigue
 * siendo un SVG y no arrastra 40 KB de path al bundle.
 */
export function BrandMark({ className, color = "currentColor", size = 42 }: BrandMarkProps) {
  return (
    <span
      className={className ? `brand-mark ${className}` : "brand-mark"}
      style={{ width: size, height: size, color }}
      aria-hidden="true"
    />
  );
}
