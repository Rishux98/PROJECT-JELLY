import { useId } from "react";

// Hand-drawn 24px line icons (no icon dependency), the brand marks for the sign-in buttons,
// and the AI copilot's jellyfish.

export type IconProps = { size?: number; className?: string };

function Svg({ size = 20, className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {children}
    </svg>
  );
}

// --- canvas tools ---
export const PointerIcon = (p: IconProps) => <Svg {...p}><path d="M5.5 3.5v15l4.2-4 2.9 6.2 2.5-1.1-2.9-6.1h5.6z" /></Svg>;
export const PanIcon = (p: IconProps) => (
  <Svg {...p}><path d="M12 3v18M3 12h18M9.5 5.5 12 3l2.5 2.5M9.5 18.5 12 21l2.5-2.5M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5" /></Svg>
);
export const RectIcon = (p: IconProps) => <Svg {...p}><rect x="3" y="6" width="18" height="12" rx="2.5" /></Svg>;
export const SquareIcon = (p: IconProps) => <Svg {...p}><rect x="5" y="5" width="14" height="14" rx="0.5" /></Svg>;
export const RoundedSquareIcon = (p: IconProps) => <Svg {...p}><rect x="5" y="5" width="14" height="14" rx="4.5" /></Svg>;
export const CircleIcon = (p: IconProps) => <Svg {...p}><circle cx="12" cy="12" r="8" /></Svg>;
export const DiamondIcon = (p: IconProps) => <Svg {...p}><path d="M12 3.5 20.5 12 12 20.5 3.5 12z" /></Svg>;
export const ParallelogramIcon = (p: IconProps) => <Svg {...p}><path d="M7.5 6H21l-4.5 12H3z" /></Svg>;
export const CylinderIcon = (p: IconProps) => (
  <Svg {...p}><ellipse cx="12" cy="6.5" rx="7" ry="2.5" /><path d="M5 6.5v11c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-11" /></Svg>
);
export const TriangleIcon = (p: IconProps) => <Svg {...p}><path d="M12 4.5 20.5 19h-17z" /></Svg>;
export const InvertedTriangleIcon = (p: IconProps) => <Svg {...p}><path d="M3.5 5h17L12 19.5z" /></Svg>;
export const TextIcon = (p: IconProps) => <Svg {...p}><path d="M5 7V5h14v2M12 5v14M9.5 19h5" /></Svg>;
export const NoteIcon = (p: IconProps) => <Svg {...p}><path d="M5 4.5h14V14l-5.5 5.5H5z" /><path d="M13.5 19.5V14H19" /></Svg>;

// --- actions ---
export const UndoIcon = (p: IconProps) => <Svg {...p}><path d="M9 13.5 4.5 9 9 4.5" /><path d="M4.5 9h10a5 5 0 0 1 0 10H11" /></Svg>;
export const RedoIcon = (p: IconProps) => <Svg {...p}><path d="m15 13.5 4.5-4.5L15 4.5" /><path d="M19.5 9h-10a5 5 0 0 0 0 10H13" /></Svg>;
export const PlusIcon = (p: IconProps) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;
export const MinusIcon = (p: IconProps) => <Svg {...p}><path d="M5 12h14" /></Svg>;
export const FitIcon = (p: IconProps) => (
  <Svg {...p}><path d="M4.5 9V5.5a1 1 0 0 1 1-1H9M15 4.5h3.5a1 1 0 0 1 1 1V9M19.5 15v3.5a1 1 0 0 1-1 1H15M9 19.5H5.5a1 1 0 0 1-1-1V15" /></Svg>
);
export const CloseIcon = (p: IconProps) => <Svg {...p}><path d="m6.5 6.5 11 11M17.5 6.5l-11 11" /></Svg>;
export const CheckIcon = (p: IconProps) => <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;
export const AlertIcon = (p: IconProps) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 8v4.5M12 16h.01" /></Svg>;
export const TrashIcon = (p: IconProps) => (
  <Svg {...p}><path d="M4.5 7h15M10 11v5.5M14 11v5.5M6.5 7l.8 11.2A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.8L17.5 7M9.5 7V4.5h5V7" /></Svg>
);
export const PencilIcon = (p: IconProps) => <Svg {...p}><path d="M4.5 19.5h4l10-10a2.83 2.83 0 0 0-4-4l-10 10z" /><path d="m13 7 4 4" /></Svg>;
export const UploadIcon = (p: IconProps) => (
  <Svg {...p}><path d="M12 15V4.5M7.5 9 12 4.5 16.5 9" /><path d="M4.5 14.5v3A2.5 2.5 0 0 0 7 20h10a2.5 2.5 0 0 0 2.5-2.5v-3" /></Svg>
);
export const DownloadIcon = (p: IconProps) => (
  <Svg {...p}><path d="M12 4.5V15M7.5 10.5 12 15l4.5-4.5" /><path d="M4.5 14.5v3A2.5 2.5 0 0 0 7 20h10a2.5 2.5 0 0 0 2.5-2.5v-3" /></Svg>
);
export const ImageIcon = (p: IconProps) => (
  <Svg {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.75" /><path d="m20.5 15.5-4.5-4.5-10 8.5" /></Svg>
);
export const CodeIcon = (p: IconProps) => <Svg {...p}><path d="M9 7.5 4.5 12 9 16.5M15 7.5l4.5 4.5-4.5 4.5" /></Svg>;
export const ChevronDownIcon = (p: IconProps) => <Svg {...p}><path d="m7 10 5 5 5-5" /></Svg>;
export const SearchIcon = (p: IconProps) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></Svg>;
export const GridIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
  </Svg>
);
export const StarIcon = ({ filled = false, ...p }: IconProps & { filled?: boolean }) => (
  <Svg {...p}>
    <path d="M12 3.5l2.63 5.33 5.87.86-4.25 4.14 1 5.86L12 16.93l-5.25 2.76 1-5.86L3.5 9.69l5.87-.86z" fill={filled ? "currentColor" : "none"} />
  </Svg>
);
export const MoreIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="5.5" r="1.5" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="12" cy="18.5" r="1.5" fill="currentColor" stroke="none" />
  </Svg>
);
export const LogoutIcon = (p: IconProps) => <Svg {...p}><path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10" /><path d="m14.5 8 4 4-4 4M18.5 12H9" /></Svg>;
export const UsersIcon = (p: IconProps) => (
  <Svg {...p}><circle cx="9" cy="8.5" r="3.5" /><path d="M3 19.5a6 6 0 0 1 12 0" /><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14.2a6 6 0 0 1 3.5 5.3" /></Svg>
);

// --- theme ---
export const SunIcon = (p: IconProps) => (
  <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></Svg>
);
export const MoonIcon = (p: IconProps) => <Svg {...p}><path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z" /></Svg>;

// --- voice ---
export const MicIcon = (p: IconProps) => <Svg {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></Svg>;
export const StopIcon = (p: IconProps) => <Svg {...p}><rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" /></Svg>;
export const SpeakerIcon = (p: IconProps) => <Svg {...p}><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></Svg>;

// --- sign-in providers (official marks, as their branding guides ask) ---
export const GoogleIcon = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={className}>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
export const GitHubIcon = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

// The AI copilot's mark: a jellyfish whose tentacles end in flowchart shapes (a start circle, a
// decision diamond, a step box). `mono` draws it in the current text colour (for a purple button);
// `animated` makes it swim (see .jelly-swim in globals.css) while the AI works. The lines take
// --jelly-line, a lighter violet on dark backgrounds.
export function JellyIcon({ size = 20, className = "", mono = false, animated = false }: IconProps & { mono?: boolean; animated?: boolean }) {
  const id = useId();
  const paint = (color: string) => (mono ? "currentColor" : color);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={`${animated ? "jelly-swim" : ""} ${className}`}>
      {!mono && (
        <defs>
          <linearGradient id={`${id}-bell`} x1="14" y1="6" x2="50" y2="36" gradientUnits="userSpaceOnUse">
            <stop stopColor="#C084FC" /><stop offset="1" stopColor="#7C3AED" />
          </linearGradient>
        </defs>
      )}
      <g className="jelly-tentacles">
        <path d="M20 33v9h-7v7.5M32 33v17.5M44 33v9h7v7.5" fill="none" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
          style={{ stroke: mono ? "currentColor" : "var(--jelly-line, #8b5cf6)" }} />
        <circle cx="13" cy="54" r="4.5" fill={paint("#F0ABFC")} />
        <path d="M32 50.5 37 55.5 32 60.5 27 55.5z" fill={paint("#C084FC")} />
        <rect x="46.5" y="49.5" width="9" height="9" rx="2" fill={paint("#A78BFA")} />
      </g>
      <g className="jelly-bell">
        <path d="M8 29C8 16.3 18.7 6 32 6s24 10.3 24 23c0 2.8-2.2 5-5 5H13c-2.8 0-5-2.2-5-5z" fill={mono ? "currentColor" : `url(#${id}-bell)`} />
        {!mono && <path d="M17 22c1.8-5.6 6.6-9.4 12.6-10.2" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="3.2" strokeLinecap="round" />}
      </g>
    </svg>
  );
}
