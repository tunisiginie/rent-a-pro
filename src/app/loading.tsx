/** Instant feedback on every navigation while the server renders the next page. */
export default function Loading() {
  return (
    <div className="fixed inset-x-0 top-14 z-30 h-0.5 overflow-hidden bg-primary/10">
      <div className="h-full w-1/3 animate-[loadbar_1s_ease-in-out_infinite] bg-primary" />
    </div>
  );
}
