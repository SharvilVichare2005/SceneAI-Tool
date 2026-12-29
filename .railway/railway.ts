import { defineRailway, github, project, service } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "SceneAI-Tool";
export default defineRailway(() => {
  const SceneAITool = service("SceneAI-Tool", {
    source: github("SharvilVichare2005/SceneAI-Tool", { branch: "main", checkSuites: false }),
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile.web" },
    healthcheck: "/api/health",
    healthcheckTimeout: 300,
    replicas: { "ams": 1 },
    networking: { privateNetworkEndpoint: "sceneai-tool" },
  });

  return project("airy-recreation", {
    variables: { managed: false },
    resources: [SceneAITool],
  });
});
