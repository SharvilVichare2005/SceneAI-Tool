import {defineConfig} from "@playwright/test"
export default defineConfig({testDir:"e2e",testMatch:"**/*.pw.ts",use:{baseURL:"http://127.0.0.1:3148",channel:process.env.CI?undefined:"chrome"}})
