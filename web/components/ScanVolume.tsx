export function ScanVolume() {
  return (
    <div className="scan-volume" aria-hidden>
      <div className="scan-solid">
        {Array.from({ length: 7 }, (_, i) => (
          <i
            key={i}
            style={{ transform: "translateZ(" + (i - 3) * 17 + "px)" }}
          />
        ))}
        <b />
      </div>
    </div>
  );
}
