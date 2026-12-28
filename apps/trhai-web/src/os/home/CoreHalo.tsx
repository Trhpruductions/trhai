// Depth around the core: a tick ring, three arcs and two tilted orbits, in the colour of what is happening (the
// stage's tone). Decoration only, and it claims nothing: the state is the word under the core. Each moving part is a
// whole element that only rotates, with no filter, so the browser turns a finished picture rather than redrawing it.

export function CoreHalo() {
  return (
    <div className="os-halo" aria-hidden="true">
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
