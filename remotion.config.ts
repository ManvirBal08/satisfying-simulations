import {Config} from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
Config.setCodec('h264');
// Canvas glow/bloom uses ctx.filter + shadowBlur, which are GPU-heavy in headless Chrome.
// Keep concurrency moderate so frames don't time out on small machines.
Config.setConcurrency(4);
