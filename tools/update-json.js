const fs = require("fs");
const p = process.argv[2];
const d = JSON.parse(fs.readFileSync(p, "utf8"));
for (const a of d.animes || []) {
  a.type = a.type || "anime";
  a.cover = a.cover || "assets/covers/attack-on-titan.jpg";
  a.titleOriginal = a.titleOriginal || a.titleRomaji || a.titleJp || "";
}
d.updatedAt = new Date().toISOString();
fs.writeFileSync(p, JSON.stringify(d, null, 2) + "\n", "utf8");
console.log("JSON OK:", d.animes.length, "item(ns)");
