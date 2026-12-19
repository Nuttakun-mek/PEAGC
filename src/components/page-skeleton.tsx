/**
 * Placeholder shown the moment someone opens a page (route `loading.tsx`), while the server is
 * still loading its data. No headings, so tests and screen readers never mistake it for the page.
 */
function Bar({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-md bg-line/70 ${className}`} />;
}

function Blocks() {
  return (
    <>
      <Bar className="h-8 w-56 max-w-full" />
      <Bar className="mt-3 h-4 w-80 max-w-full" />
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Bar className="h-20" />
        <Bar className="h-20" />
        <Bar className="h-20" />
      </div>
      <div className="mt-6 grid gap-2 rounded-xl border border-line bg-white p-5 shadow-card">
        {Array.from({ length: 6 }, (_, index) => (
          <Bar className="h-10" key={index} />
        ))}
      </div>
    </>
  );
}

/** Inside the admin layout (menu stays usable). */
export function AdminPageSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite" className="px-4 py-6 sm:px-6 lg:px-8">
      <span className="sr-only">กำลังโหลด...</span>
      <div className="mx-auto w-full max-w-7xl">
        <Blocks />
      </div>
    </div>
  );
}

/** Member, instructor and profile pages (full screen, no shared layout). */
export function PortalPageSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite" className="min-h-screen bg-canvas px-4 py-5 sm:px-6 lg:py-8">
      <span className="sr-only">กำลังโหลด...</span>
      <div className="mx-auto w-full max-w-3xl">
        <Blocks />
      </div>
    </div>
  );
}
