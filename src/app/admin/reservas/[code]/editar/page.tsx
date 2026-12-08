import { FichaReserva, type RutaFicha } from "../ficha-reserva";

export default function EditarReserva(props: RutaFicha) {
  return <FichaReserva {...props} editar />;
}
