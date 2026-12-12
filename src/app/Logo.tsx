// JellyFlow mark: a jelly drop with two connected nodes.
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 2C9 10 5 15 5 20a11 11 0 0 0 22 0c0-5-4-10-11-18Z" fill="#8B5CF6" />
      <path d="M11.5 19.5h9" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      <circle cx="11" cy="19.5" r="3" fill="#fff" />
      <circle cx="21" cy="19.5" r="3" fill="#F0ABFC" />
    </svg>
  );
}
