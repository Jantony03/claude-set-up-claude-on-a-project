// My Schedule: a departures board of the day, from Google Calendar.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o = {}) => Button({ action, args }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o })),
    quiet: (label, action, args, o = {}) => Button({ action, args }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o })),
    round: (icon, label, action, args, o = {}) => Button({ action, args }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    pair: (title, line, font = 15, o = {}) => VStack({ align: "leading", spacing: font > 13 ? 6 : 4, maxWidth: "infinity", frameAlign: "leading" }, t(title, font, "semibold", o), line ? t(line, font, "regular", { color: gray, ...o }) : null),
    chip: (value, font = 15, o = {}) => t(value, font, "bold", { color: ground, background: accent, cornerRadius: 10, height: 36, padding: { horizontal: 8 }, ...o }),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);

const { ground, ink, gray, accent, muted, t, second, hero, tile, round, root: base } = system({ ground: { light: "#121214", dark: "#121214" }, well: { light: "#232326", dark: "#232326" }, ink: { light: "#FFFFFF", dark: "#FFFFFF" }, gray: { light: "#FFFFFFB3", dark: "#FFFFFFB3" }, accent: { light: "#FEC394", dark: "#FEC394" }, muted: { light: "#FFFFFF8C", dark: "#FFFFFF8C" } });
const EVERY = 30, LATE = (EVERY - 1) * 60000, TEN = 600000, HOUR = 3600000, LEFT = { maxWidth: "infinity", frameAlign: "leading" }, P = { privacy: true };
const CALL = /^https:\/\/(meet\.google\.com\/[a-z]+-[a-z]+-[a-z]+|zoom\.us\/j\/\d+)(\?|$)/, EVENT = /^https:\/\/www\.google\.com\/calendar\/event\?/, safe = (u, form) => (form.test(u) && !/[\\\s]/.test(u) ? String(u) : "");
// With no event Google leaves the list out. Another shape is a failure. Declined, all-day, focus and out-of-office are not in the schedule.
const rowsOf = ({ data: d }) => { if (d && d.timeZone && d.events === undefined && !d.nextPageToken) return [];
  if (!d || !Array.isArray(d.events)) throw new Error("list_events gave another shape");
  return d.events.filter(e => e && e.status !== "cancelled" && /^default$/i.test(e.eventType || "default") && !e.attendees?.some?.(p => p?.self && p.responseStatus === "declined"))
    .map(e => ({ title: String(e.summary || "Busy"), a: Date.parse(e.start?.dateTime), b: Date.parse(e.end?.dateTime), join: safe(e.conferenceUrl, CALL), open: safe(e.htmlLink, EVENT) })).filter(e => e.b > e.a).sort((x, y) => x.a - y.a); };
// The one under way stays. The next takes its place 10 min before it begins, but not in the first 10 min of the one under way.
const pick = (list, now) => { const on = list.findLast(e => e.a <= now && e.b > now), next = list.find(e => e.a > now); return on && !(next && next.a - now <= TEN && now - on.a >= TEN) ? on : next; };
const clockOf = ctx => formatOf(ctx.locale, { hour: "numeric", minute: "2-digit", hour12: ctx.units.hours === 12, timeZone: ctx.timeZone });
const hmOf = ctx => { const c = clockOf(ctx); return x => c.format(new Date(x)); };

widget = {
  layout: 2,
  initialState: { events: [], week: [], weekFrom: 0, more: false, at: 0 }, refreshMinutes: EVERY,
  leftOut: { small: ["refresh"] },
  async load(ctx) {
    const from = new Date(ctx.now).setHours(0, 0, 0, 0);
    const r = await connector.call("list_events", { calendarId: "primary", startTime: new Date(from).toISOString(), endTime: new Date(from + 7 * DAY).toISOString(), timeZone: ctx.timeZone, orderBy: "startTime", pageSize: 40 });
    const all = rowsOf(r), ahead = all.filter(e => e.b > ctx.now), first = dayOf(ctx.now, ctx.timeZone), week = [0, 0, 0, 0, 0, 0, 0];
    for (const e of all) { const i = dayOf(e.a, ctx.timeZone) - first; if (i >= 0 && i < 7) week[i]++; }
    Object.assign(ctx.state, { events: ahead.slice(0, 12), more: ahead.length > 12 || !!r.data?.nextPageToken, week, weekFrom: first, at: ctx.now });
  },
  timeline(ctx) { const at = ctx.state.events.filter(e => e.b > ctx.now).slice(0, 4).flatMap(e => [e.a - HOUR, e.a - TEN, e.a, e.a + TEN, e.b]);
    return [...new Set([...at, new Date(ctx.now).setHours(24, 0, 1), ctx.loadError ? ctx.state.at + LATE + 1000 : 0])].filter(x => x > ctx.now).sort((x, y) => x - y).map(at => ({ at, state: {} })); },
  relevantNow(ctx) { return ctx.state.events.some(e => ctx.now >= e.a - TEN && ctx.now < e.a + TEN); },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  lockScreen: {
    circular: ctx => { const it = pick(ctx.state.events, ctx.now), hm = hmOf(ctx);
      return VStack({ spacing: 0 }, Icon("calendar", { font: 17, label: "Next event" }), Text(it ? (it.a <= ctx.now ? "Now" : hm(it.a)) : "Free", { font: 13, weight: "semibold", lineLimit: 1, minScale: 0.6, ...P })); },
    rectangular: ctx => { const it = pick(ctx.state.events, ctx.now), hm = hmOf(ctx);
      return VStack({ align: "leading", spacing: 0, ...LEFT },
        Text("Next up", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(it ? it.title : "Nothing scheduled", { font: 15, lineLimit: 1, ...P }),
        it ? (it.a <= ctx.now ? Text("Now · to " + hm(it.b), { font: 15, color: "secondary", lineLimit: 1, ...P }) : Text(hm(it.a), { font: 15, color: "secondary", lineLimit: 1, ...P })) : null); },
    inline: ctx => { const it = pick(ctx.state.events, ctx.now), hm = hmOf(ctx);
      return Text(it ? (it.a <= ctx.now ? "Now " : hm(it.a) + " ") + it.title : "No more events", { lineLimit: 1, ...P }); },
  },
  extraWide: ctx => widget.render(ctx),
  render(ctx) {
    const f = ctx.family, s = ctx.state, now = ctx.now, small = f === "small", day = x => dayOf(x, ctx.timeZone), today = day(now), it = pick(s.events, now);
    const again = side => round("arrow-clockwise", "Refresh", "refresh", {}, { frameAlign: side });
    if (!it) { const [big, note, icon] = s.more || (ctx.loadError && now - s.at > LATE) ? ["No events now", "Not loaded", "cloud-slash"] : !s.at ? ["Opening", "My schedule", "calendar"] : ["All clear", "No events", "check-circle"];
      return VStack({ ...base, align: "leading", spacing: 2 }, HStack({ align: "top", maxWidth: "infinity" }, tile(icon), Spacer(), small ? null : again("topTrailing")), Spacer(), hero(note, big, small ? 17 : 28, { weight: "semibold", minScale: 0.8 })); }
    const clock = clockOf(ctx), hm = x => clock.format(new Date(x)), span = e => (day(e.a) === day(e.b) ? clock.formatRange(new Date(e.a), new Date(e.b)) : hm(e.a));
    const on = e => Math.max(today, day(e.a)), wd = e => sayDay(on(e), ctx.locale, { weekday: "short" }), soon = it.a > now && it.a - now <= HOUR, mins = e => Math.round((e.b - e.a) / 60000);
    const dur = e => { const m = mins(e); return m < 60 ? m + " min" : m % 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : count(m / 60, "hour"); };
    const join = (url, word, font, o) => (url ? Link(url, HStack({ background: ink, clip: "capsule", ...o }, t(word, font, "semibold", { color: ground, fixedSize: true }))) : null);
    const rows = [it, ...s.events.filter(e => e.b > now && e !== it)], todayLeft = rows.filter(e => on(e) === today).length;
    const head = todayLeft ? count(todayLeft, "event") + " today" : "Next: " + wd(it);
    if (small) return List({ ...base, id: "events", spacing: 0, padding: { horizontal: 4 } }, Header({ height: 32 }, t(todayLeft ? todayLeft + " today" : "Next", 15, "semibold", LEFT)),
      rows.map(e => VStack({ align: "leading", spacing: 4, height: ctx.height - 64, ...LEFT },
        e.a <= now ? t("Now", 20, "bold", { color: accent }) : e === it && soon ? HStack({ spacing: 6, ...LEFT }, t("In", 20, "bold", { color: accent, fixedSize: true }), Text({ date: it.a, style: "timer" }, { font: 20, weight: "bold", color: accent, lineLimit: 1, monospacedDigit: true, fixedSize: true, ...P })) : t((on(e) === today ? "" : wd(e) + " ") + hm(e.a), 20, "bold", { color: accent, minScale: 0.7, ...P }),
        t(e.title, 15, "semibold", { ...P, lineLimit: 2 }), Spacer({ minLength: 0 }),
        join((e === it && e.join) || e.open, e === it && e.join ? "Join" : "Open", 15, { height: 36, maxWidth: "infinity", margin: { horizontal: -4 } }))));
    // A departure row: time in apricot, the title in 2 lines, the status at the right.
    const row = (e, h, size) => { const status = e.a <= now ? t("Now", size, "semibold", { color: accent, fixedSize: true })
        : e === it && soon ? Text({ date: e.a, style: "timer" }, { font: size, weight: "semibold", color: accent, monospacedDigit: true, fixedSize: true, ...P })
        : on(e) !== today ? second(wd(e), size, { fixedSize: true }) : second(dur(e), size, { color: muted, fixedSize: true, ...P });
      const words = t(e.title, size, "semibold", { ...P, lineLimit: 2, ...LEFT });
      const line = HStack({ spacing: 12, height: h, ...LEFT }, t(e.a <= now ? "Now" : hm(e.a), size, "semibold", { color: accent, monospacedDigit: true, width: Math.ceil(size * 0.7 * (ctx.units.hours === 12 ? 8 : 5)) + 2, frameAlign: "leading", ...P }), words, status);
      return e.open ? Link(e.open, line) : line; };
    const list = (items, h, size, title) => ZStack({ align: "topTrailing", ...FULL }, List({ id: "events", spacing: 0 }, Header({ height: 32, padding: { trailing: 32 } }, t(title, f === "medium" ? 15 : 17, "semibold", { ...LEFT, minScale: 0.8 })), items.map(e => row(e, h, size))), again("trailing"));
    if (f === "medium") return VStack({ ...base }, list(rows, Math.floor((ctx.height - 68) / 2), 13, head));
    // Large and up: the next event on top, the rest below.
    const label = it.a <= now ? "Now · to " + hm(it.b) : soon ? null : "Next · " + (on(it) === today ? "" : wd(it) + " ") + span(it);
    const big = it.title.length <= 13 ? 28 : it.title.length <= 36 ? 20 : 17;
    const top = VStack({ align: "leading", spacing: 6, height: 72, ...LEFT },
      label ? second(label, 15, { ...P, ...LEFT }) : HStack({ spacing: 4, ...LEFT }, second("Next · in", 15, { fixedSize: true }), Text({ date: it.a, style: "timer" }, { font: 15, color: gray, lineLimit: 1, monospacedDigit: true, fixedSize: true, ...P }), Spacer({ minLength: 0 })),
      HStack({ spacing: 12, height: 48, ...LEFT }, t(it.title, big, "bold", { ...P, lineLimit: big === 28 ? 1 : 2, accentable: true, ...LEFT }), join(it.join, "Join", 15, { height: 32, padding: { horizontal: 14 } })));
    const rest = rows.slice(1), later = rest.length ? (rest.some(e => on(e) === today) ? "Later today" : "Coming up") : "Nothing after this";
    const weekBlock = (w, h) => { const counts = s.weekFrom === today ? s.week : [], max = Math.max(1, ...counts), bw = Math.min(28, Math.floor((w - 48) / 7)), bh = h - 72;
      return VStack({ align: "leading", spacing: 8, height: h, ...LEFT }, t("This week", 15, "semibold", { color: gray }),
        HStack({ align: "bottom", spacing: 0, ...LEFT }, Array.from({ length: 7 }, (_, i) => VStack({ spacing: 4, maxWidth: "infinity" },
          t(counts[i] ?? 0, 15, "semibold", { color: i ? gray : ink, ...P }),
          ZStack({ align: "bottom", width: bw, height: bh }, Capsule({ fill: counts[i] ? (i ? accent : ink) : { color: "#FFFFFF", opacity: 0.2 }, width: bw, height: Math.max(bw, (counts[i] || 0) / max * bh), ...P })),
          second(sayDay(today + i, ctx.locale, { weekday: "short" }), 13, { color: i ? muted : ink })))));
    };
    const fit = (room, pitch) => Math.max(1, Math.floor((room - 32) / pitch)), pitchOf = (room, n) => Math.floor((room - 32) / n);
    if (f === "extraWide") { const colW = (ctx.width - 40 - 32) / 2, room = ctx.height - 40, n = fit(room, 48);
      return HStack({ ...base, align: "top", spacing: 32 }, VStack({ align: "leading", spacing: 16, width: colW, maxHeight: "infinity" }, top, weekBlock(colW, room - 88)),
        VStack({ width: colW, maxHeight: "infinity" }, rest.length ? list(rest, pitchOf(room, n), 15, later) : t(later, 17, "semibold", { ...FULL, frameAlign: "topLeading" }))); }
    const wk = f === "extraLarge" ? 132 : 0, size = wk ? 15 : 13, room = ctx.height - 40 - 72 - 12 - (wk ? wk + 16 : 0), n = fit(room, wk ? 52 : 48);
    return VStack({ ...base, align: "leading", spacing: 12 }, top,
      rest.length ? list(rest, pitchOf(room, n), size, later) : VStack({ align: "leading", spacing: 6, ...FULL, frameAlign: "topLeading" }, t(later, 17, "semibold"), second("The rest of your day is free", 15)),
      wk ? VStack({ padding: { top: 4 } }, weekBlock(ctx.width - 40, wk)) : null);
  },
};
