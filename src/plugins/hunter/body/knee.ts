import { clamp, quat, rotate, type Vec3, vec3 } from '../../creatures/kit.ts';

/** 膝盖碰到地：绕着胯到脚踝的连线往外撇，撇到刚好离地。 */
export function kneeAbove(
  floor: number,
  knee: Vec3,
  leg: { readonly hip: Vec3; readonly along: Vec3; readonly front: Vec3; readonly outward: Vec3 },
): Vec3 {
  if (knee[1] >= floor) return knee;
  const { hip, along, front, outward } = leg;
  const bent = vec3.sub(knee, hip);
  const centre = vec3.addScaled(hip, along, vec3.dot(bent, along));
  const radius = vec3.distance(knee, centre);
  const highest = Math.hypot(front[1], outward[1]);
  if (radius * highest < 1e-4) return knee;
  const angle =
    Math.atan2(outward[1], front[1]) - Math.acos(clamp((floor - centre[1]) / (radius * highest), -1, 1));
  return vec3.addScaled(
    vec3.addScaled(centre, front, Math.cos(angle) * radius),
    outward,
    Math.sin(angle) * radius,
  );
}

/** 膝盖绕着腿一步最多转多少，弧度。 */
const KNEE_RATE = 0.5;

/** 膝盖换边弯时绕过去，不在一步里翻面。bent 是胯到膝盖，before 是上一步膝盖偏在哪边。 */
export function turnKnee(bent: Vec3, along: Vec3, before: Readonly<Vec3> | undefined): Vec3 {
  if (!before) return bent;
  const reach = vec3.scale(along, vec3.dot(bent, along));
  const aside = vec3.sub(bent, reach);
  const last = vec3.addScaled(before as Vec3, along, -vec3.dot(before as Vec3, along));
  if (vec3.length(aside) < 1e-3 || vec3.length(last) < 1e-3) return bent;
  const turned = Math.atan2(vec3.dot(vec3.cross(last, aside), along), vec3.dot(last, aside));
  const back = clamp(turned, -KNEE_RATE, KNEE_RATE) - turned;
  return vec3.add(reach, rotate(aside, quat.fromAxisAngle(along, back)));
}
