import { useState } from "react";
import { HouseHeart } from "lucide-react";

const styles = ["Atlas", "Night", "Dilli"];
export function Preview() {
  const [active, set] = useState(
    () => styles.find((s) => s === sessionStorage.design) ?? styles[0],
  );
  function choose(style: string) {
    document.documentElement.dataset.design = style;
    sessionStorage.design = style;
    set(style);
  }
  return (
    <div className="preview" role="group" aria-label="Preview a design">
      {styles.map((name, i) => (
        <button
          key={name}
          type="button"
          aria-pressed={active === name}
          onClick={() => choose(name)}
        >
          <b>{"ABC"[i]}</b>
          {name}
        </button>
      ))}
    </div>
  );
}
document.documentElement.dataset.design =
  styles.find((s) => s === sessionStorage.design) ?? styles[0];
export function Brand() {
  return (
    <div className="identity">
      <span>
        <HouseHeart size={25} strokeWidth={2.2} />
      </span>
      <b>WarmLink</b>
      <small>Simulation · No real beds reserved</small>
    </div>
  );
}
export function Skyline() {
  return (
    <svg viewBox="0 0 490 100" className="skyline" aria-hidden="true">
      <circle cx="358" cy="56" r="40" fill="var(--sun)" />
      <g fill="var(--haze)">
        <path d="M2 94h21V82h13v-9h18v9h24V65h36v13h16V57h26v25h16V62h17v12h11V60h24v26h48V71h54V58h26v20h24v-8h19V52h11v14h22v13h34v15Z" />
      </g>
      <g
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        fill="var(--bg)"
      >
        <path d="M8 94h474M50 94V81h48v13M54 81V50l-3-4h17l-3 4v31M54 46v-7q5-13 11 0v7M59 32v-8m-7 16h15M83 81V50l-3-4h17l-3 4v31M83 46v-7q5-13 11 0v7M88 32v-8m-7 16h15M69 94V63h11v31M65 63l9-10 9 10z" />
        <path d="M112 94V67h72v27m-72-27v-5h72v5m-65-5v-7h58v7m-51-7q-5-16 22-29 27 13 22 29zm22-29v-9M133 55q0-15 15-29 14 14 15 29M119 94V80q4-10 9 0v14m10 0V79q10-19 20 0v15m10 0V80q5-10 9 0v14" />
        <path d="M200 94h30V81h11v13m-31-13 4-20 3-20 3-30h4l3 30 3 20 4 20h-24M214 62h16m-19-4h22m-18-16h14m-14-4h14m-11-13h8m-4-14V5" />
        <path d="M260 94V67h46v27m-46-27V56h46v11m-41-11V28h36v28m-40-28v-5h44v5zm7-5v-5h30v5m-10-5a5 5 0 0 0-10 0m-9 76V70c0-29 28-29 28 0v24m-26-56h24M260 83h9m28 0h9" />
        <path d="M338 94q-14-9-18-28 23 6 32 28m30 0q15-9 19-28-24 6-33 28M332 71l-1-16q23 5 29 39m28-23 1-16q-23 5-29 39m-14-32q2-15 14-26 12 11 14 26m-14-26v58" />
        <path d="M419 94V77h38v17m-35-17v-8h31v8m-34-8h37l-18-10zm19-10v-7M34 94V83m405 11V83m-10 11V83m20 11V83" />
        <path
          fill="none"
          d="M324 29q5-3 9 2 2-6 9-6m50 9q4-2 8 2 2-5 7-5M97 19q4-2 8 2 2-5 7-5"
        />
      </g>
    </svg>
  );
}
