export type BookingNotice = {
  id: string;
  createdAt: string;
  name: string;
} & (
  | { kind: "reservation"; bookingMode: string; code: string; shortCode: string; route: string; passengers: number }
  | { kind: "inquiry"; email: string; message: string }
  | { kind: "feedback"; ticketId: string; title: string }
);

export type BookingNoticeFeed = {
  userId: string;
  pending: BookingNotice[];
  recent: BookingNotice[];
  pendingCount: number;
};
