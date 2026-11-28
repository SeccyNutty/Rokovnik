/** Znak Visende (crvena vrpca); zamjena za logo organizacije dok ga nema. */
export function VisendaMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="#151d33" />
      <path d="M19 10h26v44L32 41 19 54z" fill="#c9281a" />
    </svg>
  );
}
