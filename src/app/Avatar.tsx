// Profile picture, or the first letter of the name on a tinted circle. No hooks: usable from
// server and client components.
export function Avatar({ name, src, size = 32, color, className = "" }: { name: string; src?: string; size?: number; color?: string; className?: string }) {
  const style = { width: size, height: size, fontSize: size * 0.42, ...(color ? { boxShadow: `0 0 0 2px ${color}` } : {}) };
  // Only show http(s) pictures: presence payloads come from other browsers.
  if (src && /^https:\/\//.test(src))
    // eslint-disable-next-line @next/next/no-img-element -- avatars come from arbitrary OAuth/storage hosts
    return <img src={src} alt="" title={name} referrerPolicy="no-referrer" className={`shrink-0 rounded-full object-cover ${className}`} style={style} />;
  return (
    <span aria-hidden title={name} className={`flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-primary ${className}`} style={style}>
      {name.charAt(0).toUpperCase() || "?"}
    </span>
  );
}
