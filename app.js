"use strict";

(() => {
  const SEG_MIN = 2; // px, narrowest segment before a bar wraps
  const PAGE = 10; // entries rendered at a time
  const main = document.getElementById("shows");
  const footer = document.getElementById("footer");
  const tip = document.getElementById("tip");

  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "short" });

  function relative(iso) {
    const then = new Date(iso);
    const secs = (then.getTime() - Date.now()) / 1000;
    const steps = [
      ["year", 31536000], ["month", 2592000], ["week", 604800],
      ["day", 86400], ["hour", 3600], ["minute", 60],
    ];
    for (const [unit, size] of steps) {
      if (Math.abs(secs) >= size) return rtf.format(Math.round(secs / size), unit);
    }
    return "just now";
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function code(ep) {
    const s = `S${pad(ep.s)}`;
    return ep.e == null ? s : `${s}E${pad(ep.e)}`;
  }

  function stateText(ep) {
    if (ep.state === "watched") return "watched";
    if (ep.state === "in_progress") return "watching";
    return "unwatched";
  }

  // The season holding show.current; otherwise the last (finished) or first (not started).
  function currentSeason(show) {
    const seasons = show.seasons;
    const cur = show.current;
    let offset = 0;
    if (cur) {
      for (const season of seasons) {
        const n = season.episodes.length;
        const byIndex = cur.index != null && cur.index >= offset && cur.index < offset + n;
        if (byIndex || (cur.index == null && season.number === cur.s)) return { season, offset };
        offset += n;
      }
    }
    if (show.total > 0 && show.watched === show.total) {
      const season = seasons[seasons.length - 1];
      return { season, offset: show.total - season.episodes.length };
    }
    return { season: seasons[0], offset: 0 };
  }

  function seasonCaption(show, season) {
    const count = show.seasons.length;
    const contiguous = show.seasons.every((s, i) => s.number === i + 1);
    const name = season.number === 0 ? "Specials" : `Season ${season.number}`;
    if (contiguous) return `${name} of ${count}`;
    return name;
  }

  // ------------------------------------------------------------ rendering

  function renderBar(show, season, offset, caption) {
    const bar = el("div", "bar");
    const eps = season.episodes;
    const watched = eps.filter((e) => e.state === "watched").length;
    const inProgress = eps.filter((e) => e.state === "in_progress").length;
    let label = `${caption}: watched ${watched} of ${eps.length} episodes`;
    if (inProgress) label += `, ${inProgress} in progress`;
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", label);
    bar.tabIndex = 0;

    const cur = show.current;
    const curIndex = cur ? (cur.index != null ? cur.index - offset : -1) : -1;
    const segs = el("div", "segs");
    segs.setAttribute("aria-hidden", "true");
    eps.forEach((ep, i) => {
      const seg = el("div", `seg ${ep.state}`);
      seg.dataset.i = i;
      const isCurrent = cur && (cur.index != null ? i === curIndex : ep.s === cur.s && ep.e === cur.e);
      if (isCurrent) seg.classList.add("current");
      segs.append(seg);
    });
    bar.append(segs);

    bar._episodes = eps;
    bar._minWidth = eps.length * SEG_MIN + Math.max(0, eps.length - 1);
    return bar;
  }

  function position(show) {
    const cur = show.current;
    if (!cur) return show.watched === show.total ? "Finished" : "";
    return cur.state === "in_progress" ? code(cur) : `Next: ${code(cur)}`;
  }

  function renderCard(show) {
    const card = el("article", "card");
    const h = el("h2", null, show.name);
    if (show.year) h.append(el("span", "year", String(show.year)));
    card.append(h);

    const meta = el("p", "meta");
    const now = el("span", "now");
    now.append(el("span", "pos", position(show)));
    if (show.current && show.current.title) {
      now.append(el("span", "sep", "·"), el("span", "ep-title", show.current.title));
    }
    meta.append(now);
    if (show.last_activity) meta.append(when("updated", show.last_activity));
    if (show.seasons && show.seasons.length) {
      const { season, offset } = currentSeason(show);
      const caption = seasonCaption(show, season);
      card.append(meta, el("p", "season-caption", caption), renderBar(show, season, offset, caption));
    } else {
      card.append(meta);
    }
    return card;
  }

  function when(verb, iso) {
    const t = el("time", "when", `${verb} ${relative(iso)}`);
    t.dateTime = iso;
    t.title = fullDate.format(new Date(iso));
    return t;
  }

  function runtime(min) {
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    if (!h) return `${m}m`;
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  function renderMovie(movie) {
    const card = el("article", "card");
    const h = el("h2", null, movie.name);
    if (movie.year) h.append(el("span", "year", String(movie.year)));
    card.append(h);

    const meta = el("p", "meta");
    const now = el("span", "now");
    now.append(el("span", "pos", "Finished"));
    if (movie.runtime_min) now.append(el("span", "sep", "·"), el("span", "ep-title", runtime(movie.runtime_min)));
    meta.append(now);
    if (movie.last_activity) meta.append(when("watched", movie.last_activity));

    card.append(meta);
    return card;
  }

  // Switch a bar between one proportional row and wrapped fixed-width cells.
  function layout(bar) {
    const wrap = bar.clientWidth > 0 && bar.clientWidth < bar._minWidth;
    bar.classList.toggle("wrap", wrap);
  }

  function layoutAll() {
    for (const bar of main.querySelectorAll(".bar")) layout(bar);
  }

  // ------------------------------------------------------------ tooltip

  let active = null; // { bar, index, pinned }

  function nearestSeg(bar, x, y) {
    let best = null;
    let bestDist = Infinity;
    for (const seg of bar.querySelectorAll(".seg")) {
      const r = seg.getBoundingClientRect();
      const dx = Math.max(0, r.left - x, x - r.right);
      const dy = Math.max(0, r.top - y, y - r.bottom);
      const d = dx + dy * 4;
      if (d < bestDist) { bestDist = d; best = seg; }
      if (d === 0) break;
    }
    return best;
  }

  function show(bar, index, pinned) {
    hide();
    const seg = bar.querySelector(`.seg[data-i="${index}"]`);
    const ep = bar._episodes[index];
    if (!seg || !ep) return;
    active = { bar, index, pinned };
    seg.classList.add("active");

    tip.replaceChildren(
      el("span", "code", code(ep)),
      document.createTextNode(` · ${ep.title || "Untitled"} · ${stateText(ep)}`),
    );
    tip.hidden = false;

    const r = seg.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const margin = 8;
    let left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - t.width - margin));
    let top = r.top - t.height - 8;
    if (top < margin) top = r.bottom + 8;
    tip.style.left = `${left + window.scrollX}px`;
    tip.style.top = `${top + window.scrollY}px`;
  }

  function hide() {
    if (!active) return;
    const seg = active.bar.querySelector(`.seg[data-i="${active.index}"]`);
    if (seg) seg.classList.remove("active");
    active = null;
    tip.hidden = true;
  }

  function fromEvent(bar, e, pinned) {
    const seg = nearestSeg(bar, e.clientX, e.clientY);
    if (seg) show(bar, Number(seg.dataset.i), pinned);
  }

  function wire(bar) {
    bar.addEventListener("pointermove", (e) => {
      if (e.pointerType === "mouse" && !(active && active.pinned && active.bar !== bar)) {
        fromEvent(bar, e, false);
      } else if (e.pointerType !== "mouse" && e.buttons) {
        fromEvent(bar, e, true); // touch/pen scrub
      }
    });
    bar.addEventListener("pointerdown", (e) => fromEvent(bar, e, true));
    bar.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse" && active && !active.pinned) hide();
    });
    bar.addEventListener("keydown", (e) => {
      const last = bar._episodes.length - 1;
      const cur = active && active.bar === bar ? active.index : -1;
      const next = {
        ArrowRight: Math.min(cur + 1, last),
        ArrowLeft: Math.max(cur - 1, 0),
        Home: 0,
        End: last,
      }[e.key];
      if (next != null) {
        e.preventDefault();
        show(bar, next, true);
      } else if (e.key === "Escape") {
        hide();
      }
    });
    bar.addEventListener("blur", hide);
  }

  document.addEventListener("pointerdown", (e) => {
    if (active && !active.bar.contains(e.target)) hide();
  });

  // ------------------------------------------------------------ boot

  function status(text) {
    main.replaceChildren(el("p", "status", text));
  }

  // Render `entries` PAGE at a time: the next page loads when the end of the list scrolls
  // near the viewport, or from the "Load more" button (always there while more remain).
  function paginate(entries) {
    let rendered = 0;
    let more = null;
    let count = null;
    let observer = null;

    function next() {
      const nodes = entries.slice(rendered, rendered + PAGE).map((e) => e.render(e.item));
      rendered += nodes.length;
      main.append(...nodes);
      for (const node of nodes) {
        for (const bar of node.querySelectorAll(".bar")) {
          wire(bar);
          layout(bar);
        }
      }
      if (!more) return;
      if (rendered >= entries.length) {
        if (observer) observer.disconnect();
        more.remove();
        return;
      }
      count.textContent = `${rendered} of ${entries.length}`;
      if (observer) {
        // Re-observing reports the current intersection, so a page that still leaves the
        // sentinel in range loads the next one too.
        observer.unobserve(more);
        observer.observe(more);
      }
    }

    main.replaceChildren();
    if (entries.length > PAGE) {
      more = el("div", "more");
      const button = el("button", null, "Load more");
      button.type = "button";
      button.addEventListener("click", next);
      count = el("span", "count");
      more.append(button, count);
      main.after(more);
      if ("IntersectionObserver" in window) {
        observer = new IntersectionObserver(
          (records) => {
            if (records.some((r) => r.isIntersecting)) next();
          },
          { rootMargin: "400px" },
        );
      }
    }
    next();
  }

  async function load() {
    let data;
    try {
      const res = await fetch(`data/progress.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (err) {
      status(`Couldn't load progress right now (${err.message}). Try again later.`);
      footer.textContent = "synced from Jellyfin";
      return;
    }

    // Shows and films in one list, newest activity first; undated last (stable, so ties
    // keep sync's order).
    const series = Array.isArray(data.series) ? data.series : [];
    const movies = Array.isArray(data.movies) ? data.movies : [];
    const entries = [
      ...series.map((item) => ({ item, render: renderCard })),
      ...movies.map((item) => ({ item, render: renderMovie })),
    ];
    const at = (e) => Date.parse(e.item.last_activity) || -Infinity;
    entries.sort((a, b) => at(b) - at(a) || 0);
    if (entries.length === 0) {
      status("Nothing in progress right now.");
    } else {
      paginate(entries);
      let width = main.clientWidth;
      new ResizeObserver(() => {
        if (main.clientWidth === width) return;
        width = main.clientWidth;
        hide();
        layoutAll();
      }).observe(main);
    }

    footer.replaceChildren(document.createTextNode("synced from Jellyfin"));
    if (data.generated) {
      footer.append(document.createTextNode(" · "));
      const t = el("time", null, `updated ${relative(data.generated)}`);
      t.dateTime = data.generated;
      t.title = fullDate.format(new Date(data.generated));
      footer.append(t);
    }
  }

  load();
})();
