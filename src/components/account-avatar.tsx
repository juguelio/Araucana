import Image from "next/image";
import styles from "./account-avatar.module.css";

export function AccountAvatar({ name, photoVersion, size = 36 }: { name: string; photoVersion?: number; size?: number }) {
  return (
    <span className={styles.avatar} style={{ width: size, height: size }} aria-hidden="true">
      {photoVersion ? (
        <Image src={`/perfil/foto?v=${photoVersion}`} alt="" width={size} height={size} unoptimized />
      ) : (
        name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase()
      )}
    </span>
  );
}
