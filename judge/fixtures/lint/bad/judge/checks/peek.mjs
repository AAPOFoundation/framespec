import { arcLength } from '../../packages/core/src/modules/curve/arc.ts';
export default { id: 'peek', run: () => ({ score: arcLength(1, 1), evidence: {}, fix: '' }) };
