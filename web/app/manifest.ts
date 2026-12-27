export default function manifest() {
  return {
    name: "SceneAI Studio",
    short_name: "SceneAI",
    start_url: "/",
    display: "standalone",
    icons:[{src:"/scene.svg",sizes:"any",type:"image/svg+xml"}],background_color:"#f6f7fc",
    theme_color: "#5939db",
  };
}
