import "./core-halo.css";

// Depth around the core: a tick ring, three arcs and two tilted orbits, in the colour of what is happening (the
// stage's tone on Home, the one passed in on the startup screen). Decoration only, and it claims nothing: the state
// is in words beside it. Each moving part is a whole element that only rotates, with no filter, so the browser turns
// a finished picture rather than redrawing it.

export function CoreHalo({ tone }: { tone?: "think" | "ok" | "warn" | "danger" }) {
  return (
    <div className={`os-halo${tone ? ` ${tone}` : ""}`} aria-hidden="true">
      <svg className="os-halo-ring ticks" viewBox="0 0 200 200">
        <circle cx="100" cy="100" r="98" pathLength={360} strokeDasharray="0.6 5.4" />
      </svg>
      <svg className="os-halo-ring arcs" viewBox="0 0 200 200">
        <circle cx="100" cy="100" r="93" pathLength={360} strokeDasharray="46 74" />
      </svg>
      {["one", "two"].map((name) => (
        <div key={name} className={`os-halo-orbit ${name}`}>
          <svg className="os-halo-spin" viewBox="0 0 200 200">
            <circle cx="100" cy="100" r="96" />
            <circle className="bead" cx="196" cy="100" r="2.6" />
          </svg>
        </div>
      ))}
    </div>
  );
}
