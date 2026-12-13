import { JellyIcon } from "./icons";

// JellyFlow mark: the jellyfish whose tentacles end in flowchart shapes, the same mark as the AI
// copilot (JellyIcon). The browser-tab icon, src/app/icon.svg, draws it too.
export function Logo({ size = 28 }: { size?: number }) {
  return <JellyIcon size={size} />;
}
