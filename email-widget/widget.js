// My Inbox: an arrivals board of unread Gmail, to pair with My Schedule.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    round: (icon, label, action, args, o = {}) => Button({ action, args }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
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

const { ink, gray, accent, muted, t, second, hero, tile, round, root: base } = system({ ground: { light: "#121214", dark: "#121214" }, well: { light: "#232326", dark: "#232326" }, ink: { light: "#FFFFFF", dark: "#FFFFFF" }, gray: { light: "#FFFFFFB3", dark: "#FFFFFFB3" }, accent: { light: "#FEC394", dark: "#FEC394" }, muted: { light: "#FFFFFF8C", dark: "#FFFFFF8C" } });
const EVERY = 15, LATE = (EVERY - 1) * 60000, MAX = 12, LEFT = { maxWidth: "infinity", frameAlign: "leading" }, P = { privacy: true };
const TABS = [["CATEGORY_PERSONAL", "Primary"], ["CATEGORY_UPDATES", "Updates"], ["CATEGORY_PROMOTIONS", "Promotions"], ["CATEGORY_SOCIAL", "Social"], ["CATEGORY_FORUMS", "Forums"]];
const str = v => (typeof v === "string" ? v : "");
const plain = s => str(s).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const link = u => (/^https:\/\/mail\.google\.com\//.test(u) && !/[\\\s]/.test(u) ? String(u) : "");
// With no mail Gmail answers {}. Another shape throws, so that the error shows and "Inbox zero" never lies.
const rowsOf = r => { const d = r.data; if (d && typeof d === "object" && !Array.isArray(d) && d.threads === undefined && !d.nextPageToken) return [];
  if (!d || !Array.isArray(d.threads)) throw new Error("search_threads gave another shape");
  return d.threads.filter(x => x && x.id).map(x => { const m = (Array.isArray(x.messages) && x.messages[x.messages.length - 1]) || {}, who = str(m.sender);
    const name = (Array.isArray(m.addressDisplayNames) && m.addressDisplayNames.find(a => a && a.emailAddress && a.emailAddress.toLowerCase() === who.toLowerCase())?.displayName) || who.replace(/@.*$/, "") || "Unknown sender";
    return { id: String(x.id), from: plain(name), subject: plain(m.subject) || "(no subject)", at: Date.parse(m.date) || 0, url: link(x.viewUrl) || link(m.viewUrl) }; }); };
const say = n => (n == null ? "" : new Intl.NumberFormat("en-US").format(n));

widget = {
  layout: 2,
  initialState: { mails: [], more: false, unread: null, tabs: [], at: 0 }, refreshMinutes: EVERY,
  leftOut: { small: ["refresh"] },
  async load(ctx) {
    const r = await connector.call("search_threads", { query: "is:unread in:inbox", pageSize: MAX, view: "THREAD_VIEW_SUMMARY" }), all = rowsOf(r);
    let unread = null, tabs = [];
    try { const labels = (await connector.call("list_labels", {})).data?.labels; if (Array.isArray(labels)) { const by = id => labels.find(l => l && l.labelId === id);
      const n = by("INBOX")?.threadsUnread; unread = typeof n === "number" ? n : null; tabs = TABS.map(([id, name]) => [name, +(by(id)?.threadsUnread) || 0]); } } catch (e) {}
    Object.assign(ctx.state, { mails: all.slice(0, MAX), more: all.length >= MAX || !!r.data?.nextPageToken, unread, tabs, at: ctx.now });
  },
  timeline(ctx) { const old = ctx.state.at + LATE + 1000; return ctx.loadError && ctx.state.at && old > ctx.now ? [{ at: old, state: {} }] : []; },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  lockScreen: {
    circular: ctx => { const s = ctx.state, n = s.unread ?? s.mails.length;
      return VStack({ spacing: 0 }, Icon("envelope", { font: 17, label: "Unread mail" }), Text(n > 9999 ? Math.round(n / 1000) + "K" : String(n), { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const s = ctx.state, n = s.unread ?? s.mails.length, m = s.mails[0];
      return VStack({ align: "leading", spacing: 0, ...LEFT }, Text("Mail", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(say(n) + (s.unread == null && s.more ? "+" : "") + " unread", { font: 15, lineLimit: 1, minScale: 0.6 }),
        m ? Text(m.from, { font: 15, color: "secondary", lineLimit: 1, ...P }) : null); },
    inline: ctx => { const s = ctx.state, n = s.unread ?? s.mails.length; return Text(say(n) + (s.unread == null && s.more ? "+" : "") + " unread emails", { lineLimit: 1, minScale: 0.6 }); },
  },
  extraWide: ctx => widget.render(ctx),
  render(ctx) {
    const f = ctx.family, s = ctx.state, now = ctx.now, small = f === "small", list = s.mails;
    const again = side => round("arrow-clockwise", "Refresh", "refresh", {}, { frameAlign: side });
    const failed = !!ctx.loadError && now - s.at > LATE;
    if (!list.length) { const [big, note, icon] = failed ? ["No mail now", "Not loaded", "cloud-slash"] : !s.at ? ["Opening", "My inbox", "envelope"] : ["Inbox zero", "Nothing unread", "check-circle"];
      return VStack({ ...base, align: "leading", spacing: 2 }, HStack({ align: "top", maxWidth: "infinity" }, tile(icon), Spacer(), small ? null : again("topTrailing")), Spacer(), hero(note, big, small ? 17 : 28, { weight: "semibold", minScale: 0.8 })); }
    const zone = ctx.timeZone, today = dayOf(now, zone), clock = formatOf(ctx.locale, { hour: "numeric", minute: "2-digit", hour12: ctx.units.hours === 12, timeZone: zone });
    const when = x => { const d = dayOf(x, zone); return !x ? "" : d === today ? clock.format(new Date(x)) : today - d < 7 ? formatOf(ctx.locale, { weekday: "short", timeZone: zone }).format(new Date(x)) : formatOf(ctx.locale, { month: "short", day: "numeric", timeZone: zone }).format(new Date(x)); };
    const total = s.unread ?? list.length, plus = s.unread == null && s.more ? "+" : "", head = say(total) + plus + " unread";
    if (small) return List({ ...base, id: "mails", spacing: 0, padding: { horizontal: 4 } }, Header({ height: 32 }, t(total > 999 ? "Unread" : total + plus + " new", 15, "semibold", LEFT)),
      list.map(m => { const who = HStack({ height: 32, ...LEFT }, t(m.from, 15, "semibold", P));
        return VStack({ align: "leading", spacing: 0, height: ctx.height - 64, ...LEFT }, t(when(m.at), 20, "bold", { color: accent, ...P }),
          m.url ? Link(m.url, who) : who, second(m.subject, 13, { ...P, lineLimit: 2, ...LEFT }), Spacer({ minLength: 0 })); }));
    // An arrival row: time in apricot, the sender over the subject.
    const row = (m, h, size) => { const tw = Math.ceil(size * 0.7 * (ctx.units.hours === 12 ? 8 : 5)) + 2;
      const line = HStack({ spacing: 12, height: h, ...LEFT }, t(when(m.at), size, "semibold", { color: accent, monospacedDigit: true, width: tw, frameAlign: "leading", ...P }),
        VStack({ align: "leading", spacing: size > 13 ? 6 : 4, ...LEFT }, t(m.from, size, "semibold", { ...P, ...LEFT }), second(m.subject, size, { ...P, ...LEFT })));
      return m.url ? Link(m.url, line) : line; };
    const rows = (items, h, size, title) => ZStack({ align: "topTrailing", ...FULL }, List({ id: "mails", spacing: 0 }, Header({ height: 32, padding: { trailing: 32 } }, t(title, f === "medium" ? 15 : 17, "semibold", { ...LEFT, minScale: 0.8 })), items.map(m => row(m, h, size))), again("trailing"));
    if (f === "medium") return VStack({ ...base }, rows(list, Math.floor((ctx.height - 68) / 2), 13, head));
    // Large and up: the count on top, the newest mail below.
    const top = VStack({ align: "leading", spacing: 2, height: 64, ...LEFT }, second("Unread in your inbox", 15), t(say(total) + plus, 34, "bold", { color: accent, contentTransition: "numericText", accentable: true }));
    const tabBlock = (w, h) => { const tabs = s.tabs.length ? s.tabs : TABS.map(([, name]) => [name, 0]), max = Math.max(1, ...tabs.map(x => x[1])), bw = w - 100 - 64;
      return VStack({ align: "leading", spacing: 4, height: h, ...LEFT }, t("Unread by tab", 15, "semibold", { color: gray }),
        tabs.map(([name, n], i) => HStack({ spacing: 12, height: 20, ...LEFT }, second(name, 13, { width: 88, frameAlign: "leading", color: i ? gray : ink }),
          ZStack({ align: "leading", width: bw, height: 10 }, Capsule({ fill: { color: "#FFFFFF", opacity: 0.15 }, width: bw, height: 10 }), Capsule({ fill: i ? accent : ink, width: Math.max(10, n / max * bw), height: 10, ...P })),
          t(say(n), 13, "semibold", { width: 52, frameAlign: "trailing", monospacedDigit: true, color: i ? gray : ink }))));
    };
    const fit = (room, pitch) => Math.max(1, Math.floor((room - 32) / pitch)), pitchOf = (room, n) => Math.floor((room - 32) / n);
    if (f === "extraWide") { const colW = (ctx.width - 40 - 32) / 2, room = ctx.height - 40, n = fit(room, 52);
      return HStack({ ...base, align: "top", spacing: 32 }, VStack({ align: "leading", spacing: 16, width: colW, maxHeight: "infinity" }, top, Spacer({ minLength: 0 }), tabBlock(colW, 160)),
        VStack({ width: colW, maxHeight: "infinity" }, rows(list, pitchOf(room, n), 15, "Newest"))); }
    const tb = f === "extraLarge" ? 140 : 0, size = 13, room = ctx.height - 40 - 64 - 12 - (tb ? tb + 16 : 0), n = fit(room, 48);
    return VStack({ ...base, align: "leading", spacing: 12 }, top, rows(list, pitchOf(room, n), size, "Newest"), tb ? VStack({ padding: { top: 4 } }, tabBlock(ctx.width - 40, tb)) : null);
  },
};
