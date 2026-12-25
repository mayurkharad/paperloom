export const tmpdir = () => '/tmp';
export const cpus = () => Array.from({ length: navigator.hardwareConcurrency || 2 });
export default { tmpdir, cpus };
