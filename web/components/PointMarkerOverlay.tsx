"use client";
import type { Point, ImageLayout } from "@/types/api";

interface Props {
  points: Point[];
  imageLayout?: ImageLayout;
  objectName?: string;
}

export function PointMarkerOverlay({ points, imageLayout, objectName }: Props) {
  return (
    <div className="pin-field absolute inset-0 z-20 pointer-events-none">
      {points.map(({ x, y, label }, i) => {
        const title =
          (objectName || label || "Point") +
          " " +
          (i + 1) +
          " · " +
          Math.round(x * 100) +
          "%, " +
          Math.round(y * 100) +
          "%";
        return (
          <span
            key={i}
            className="scene-pin"
            title={title}
            tabIndex={0}
            aria-label={title}
            style={{
              left: imageLayout
                ? imageLayout.x + x * imageLayout.width
                : x * 100 + "%",
              top: imageLayout
                ? imageLayout.y + y * imageLayout.height
                : y * 100 + "%",
              animationDelay: Math.min(i * 25, 500) + "ms",
            }}
          >
            {points.length <= 30 ? i + 1 : null}
          </span>
        );
      })}
    </div>
  );
}
export default PointMarkerOverlay;
