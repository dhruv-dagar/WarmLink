import { useState, useRef, useEffect } from "react";
import { MapPinned, Search } from "lucide-react";
import { origins } from "./locations.ts";

const choices = origins
  .map(({ name }, id) => ({ name, id }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

export function StartSearch({
  name,
  choose,
}: {
  name: string;
  choose: (id: number) => void;
}) {
  const [query, edit] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = choices.filter((c) =>
    c.name.toLowerCase().includes(query?.toLowerCase().trim() ?? ""),
  );
  const open = query !== null;
  const item = results[active];
  useEffect(() => {
    if (open)
      document
        .getElementById("place-" + item?.id)
        ?.scrollIntoView({ block: "nearest" });
  }, [item, open]);
  function select(id: number) {
    choose(id);
    edit(null);
    // Keep keyboard focus so Tab continues to group size.
    input.current?.select();
  }
  return (
    <div className="locationField">
      <label htmlFor="start">
        <MapPinned size={18} />
        Starting point
      </label>
      <div className="lookup">
        <Search size={16} aria-hidden="true" />
        <input
          ref={input}
          id="start"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls="places"
          aria-activedescendant={open && item ? "place-" + item.id : undefined}
          placeholder="Search Delhi"
          value={query ?? name}
          title={name}
          onFocus={() => {
            edit("");
            setActive(0);
          }}
          onClick={() => {
            if (!open) {
              edit("");
              setActive(0);
            }
          }}
          onBlur={() => edit(null)}
          onChange={(e) => {
            edit(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              edit(null);
              return;
            }
            if (!open) {
              if (["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) {
                e.preventDefault();
                edit("");
                setActive(e.key === "ArrowUp" ? choices.length - 1 : 0);
              }
              return;
            }
            if (e.key === "Enter" && item) {
              e.preventDefault();
              select(item.id);
            }
            if (
              (e.key === "ArrowDown" || e.key === "ArrowUp") &&
              results.length
            ) {
              e.preventDefault();
              setActive(
                (active + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                  results.length,
              );
            }
          }}
        />
        <div
          className="placeList"
          id="places"
          role="listbox"
          aria-label="Delhi locations"
          hidden={!open}
        >
          {open &&
            results.map(({ name, id }, index) => (
              <div
                role="option"
                key={id}
                id={"place-" + id}
                aria-selected={active === index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(id)}
              >
                {name}
              </div>
            ))}
          {open && !item && (
            <div role="option" aria-disabled="true" aria-selected="false">
              No match. Try another place or tap the map.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
