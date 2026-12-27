import type { Config } from "jest";

const config: Config = {
    preset: "ts-jest/presets/default-esm",
    testEnvironment: "node",
    extensionsToTreatAsEsm: [".ts"],
    moduleNameMapper: {
        "^(\\.{1,2}/.*)\\.js$": "$1",
    },
    transform: {
        "^.+\\.tsx?$": [
            "ts-jest",
            {
                useESM: true,
                tsconfig: "tsconfig.jest.json",
            },
        ],
    },
    testMatch: ["**/tsl/ts/test/**/*.test.ts", "**/route_planner/test/**/*.test.ts", "**/atlas/test/**/*.test.ts", "**/voronoi/test/**/*.test.ts"],
};

export default config;
