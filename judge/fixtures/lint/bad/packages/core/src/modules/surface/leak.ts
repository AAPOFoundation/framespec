import { arcLength } from '../curve/arc.ts';
import { registry } from '../../registry.ts';
export const area = (r: number, a: number, l: number) => arcLength(r, a) * l + registry.size;
