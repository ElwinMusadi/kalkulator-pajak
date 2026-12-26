import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"

// Tailwind v4 mengabaikan kelas yang tidak dikenal tanpa peringatan, dan tidak
// membuat varian (`data-[state=open]:…`) untuk kelas CSS biasa. Setiap kelas
// gerak yang dipakai komponen harus punya definisi yang cocok di index.css.
const root = new URL("../src/", import.meta.url)
const css = readFileSync(new URL("index.css", root), "utf8")

const BUILT_IN = new Set(["animate-spin", "animate-pulse", "animate-none"])
const MOTION_CLASS =
  /(?<variant>[\w\-[\]=]+:)?(?<name>(?:animate|fade-in|fade-out|zoom-in|zoom-out|slide-in-from|slide-out-to)-[a-z0-9-]+)/g

let checked = 0
for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".tsx")) continue
  for (const { groups } of readFileSync(new URL(file.replaceAll("\\", "/"), root), "utf8").matchAll(MOTION_CLASS)) {
    const { name, variant } = groups as { name: string; variant?: string }
    if (BUILT_IN.has(name)) continue
    checked++
    const utility = new RegExp(`@utility ${name} \\{`).test(css)
    const plain = new RegExp(`(^|\\n)\\.${name} \\{`).test(css)
    assert.ok(
      variant ? utility : utility || plain,
      `${file}: ${variant ?? ""}${name} tidak menghasilkan CSS`,
    )
  }
}
assert.ok(checked > 20, `kelas gerak terbaca: ${checked}`)

// Akordeon terbuka tidak boleh mengunci tinggi: isinya bisa bertambah.
const accordionDown = /@utility animate-accordion-down \{\s*animation:([^;]+);/.exec(css)
assert.ok(accordionDown)
assert.doesNotMatch(accordionDown[1], /both|forwards/)

console.log("motion: OK")
