import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

// GitHub says where the site is, so it works below another address and at one of its own.
const site = process.env.ORIGIN || "http://localhost:4321";
const base = `${(process.env.BASE_PATH ?? "").replace(/\/$/, "")}/`;

export default defineConfig({
  site,
  base,
  trailingSlash: "always",
  integrations: [
    starlight({
      title: "layoutsnag",
      logo: { light: "./src/logo.svg", dark: "./src/logo-on-dark.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/abdullahrather/layoutsnag" }],
      customCss: ["@fontsource-variable/geist", "./src/styles/theme.css"],
      components: { Hero: "./src/components/Hero.astro" },
      credits: false,
      head: [
        { tag: "meta", attrs: { property: "og:image", content: `${site}${base}preview.png` } },
        { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
      ],
      sidebar: [
        { label: "Use", items: ["options", "problems", "settings"] },
        { label: "In your project", items: ["pull-requests", "playwright"] },
        { label: "Results", items: ["results"] },
      ],
    }),
  ],
});
