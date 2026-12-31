// Build the same practice screen for offline presentations. No environment injection.
const bundle = await Bun.build({
  entrypoints: ["./apps/web/standalone.tsx"],
  target: "browser",
  minify: true,
  env: "disable",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!bundle.success)
  throw new AggregateError(bundle.logs, "Practice bundle failed");
if (bundle.outputs.length !== 1)
  throw Error("Expected one self-contained browser script");
const js = (await bundle.outputs[0].text()).replace(
  /<\/script/gi,
  "<\\/script",
);
const css = await Bun.file("apps/web/app/demo/demo.css").text();
const dest = "data/reports/DeliveryRescue-Demo.html";
await Bun.write(
  dest,
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>DeliveryRescue · Offline practice</title>
<style>body{background:#eef2f2;margin:0;font-family:system-ui,sans-serif}${css}</style></head>
<body><div id="root"></div><script type="module">${js}</script></body></html>`,
);
console.log(dest);
