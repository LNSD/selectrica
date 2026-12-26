import type { ImageSourcePropType } from 'react-native';

export interface ToolLogo {
  readonly source: ImageSourcePropType;
  /** Whether the logo is one shape without a colour of its own, which takes the text's. */
  readonly tinted?: boolean;
}

/**
 * The logo of each tool, by the server's word for its kind. They are third-party marks that this project's licence does
 * not cover: `assets/images/tools/README.md` says where each comes from. A kind that is not here has no logo.
 */
export const toolLogos: ReadonlyMap<string, ToolLogo> = new Map([
  ['antigravity', { source: require('../../assets/images/tools/antigravity.png') }],
  ['claude', { source: require('../../assets/images/tools/claude.png') }],
  ['codearts', { source: require('../../assets/images/tools/codearts.png') }],
  ['codebuddy', { source: require('../../assets/images/tools/codebuddy.png') }],
  ['codex', { source: require('../../assets/images/tools/codex.png'), tinted: true }],
  ['copilot', { source: require('../../assets/images/tools/copilot.png'), tinted: true }],
  ['cursor', { source: require('../../assets/images/tools/cursor.png') }],
  ['deveco', { source: require('../../assets/images/tools/deveco.png') }],
  ['dim', { source: require('../../assets/images/tools/dim.png') }],
  ['dsh', { source: require('../../assets/images/tools/dsh.png'), tinted: true }],
  ['hermes', { source: require('../../assets/images/tools/hermes.png') }],
  ['kiro', { source: require('../../assets/images/tools/kiro.png') }],
  ['mcode', { source: require('../../assets/images/tools/mcode.png'), tinted: true }],
  ['muse', { source: require('../../assets/images/tools/muse.png') }],
  ['museapp', { source: require('../../assets/images/tools/museapp.png') }],
  // Oh-My-Pi, which upstream draws with Pi's logo.
  ['omp', { source: require('../../assets/images/tools/pi.png') }],
  ['openclaw', { source: require('../../assets/images/tools/openclaw.png') }],
  ['opencode', { source: require('../../assets/images/tools/opencode.png') }],
  ['pi', { source: require('../../assets/images/tools/pi.png') }],
  ['qoder', { source: require('../../assets/images/tools/qoder.png'), tinted: true }],
  ['qoder_cloud', { source: require('../../assets/images/tools/qoder.png'), tinted: true }],
  ['qoderclicn', { source: require('../../assets/images/tools/qoder.png'), tinted: true }],
  ['qwen', { source: require('../../assets/images/tools/qwen.png') }],
  ['qwenpaw', { source: require('../../assets/images/tools/qwenpaw.png'), tinted: true }],
  ['reasonix', { source: require('../../assets/images/tools/reasonix.png') }],
  ['traecli', { source: require('../../assets/images/tools/traecli.png') }],
]);
