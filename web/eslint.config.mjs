import next from "eslint-config-next/core-web-vitals"
const config=[...next,{ignores:[".next-dev/**"]},
// Existing pages hydrate browser storage and media state after server rendering.
{files:["app/{analysis,editor,settings}/page.tsx","context/*.tsx"],rules:{"react-hooks/set-state-in-effect":"warn"}}]
export default config