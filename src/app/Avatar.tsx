// Profile picture, or the first letter of the name on a tinted circle. No hooks: usable from
// server and client components.
export function Avatar({ name, src, size = 32, color, label, className = "" }: {
  name: string; src?: string; size?: number; color?: string; label?: string; className?: string;
}) {
  const style = { width: size, height: size, fontSize: size * 0.42, ...(color ? { boxShadow: `0 0 0 2px ${color}` } : {}) };
  // Only show http(s) pictures: presence payloads come from other browsers.
  if (src && /^https:\/\//.test(src))
    // eslint-disable-next-line @next/next/no-img-element -- avatars come from arbitrary OAuth/storage hosts
    return <img src={src} alt="" title={label ?? name} referrerPolicy="no-referrer" className={`shrink-0 rounded-full object-cover ${className}`} style={style} />;
  return (
    <span aria-hidden title={label ?? name} className={`flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-primary ${className}`} style={style}>
      {name.charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** A teammate's picture with a green dot while they have JellyFlow open; slightly faded when they don't. */
export function StatusAvatar({ name, src, size = 28, color, online, where, className = "" }: {
  name: string; src?: string; size?: number; color?: string; online: boolean; where?: string; className?: string;
}) {
  const label = `${name}: ${online ? where ?? "online" : "offline"}`;
  const dot = Math.max(10, Math.round(size * 0.36));
  return (
    <span role="img" aria-label={label} className={`relative inline-flex shrink-0 rounded-full border-2 border-tab ${className}`}>
      <Avatar name={name} src={src} size={size} color={color} label={label} className={online ? "" : "opacity-55 grayscale"} />
      {online && (
        <span aria-hidden data-online className="absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-tab bg-emerald-500"
          style={{ width: dot, height: dot }} />
      )}
    </span>
  );
}
