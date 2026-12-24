import { defineConfig } from 'vitest/config';
import { offlineProjects, testTags } from './vitest.config';

// Mutation testing runs only the suites that need no server and pass on any change: not the claim, which fails
// while an owed outcome has no exchange, nor the suites that start containers.
export default defineConfig({ test: { projects: offlineProjects, tags: testTags } });
