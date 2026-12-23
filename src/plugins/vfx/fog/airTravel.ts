/** 空气跟着风走过的路。雾的花纹靠它漂移；风速会变，乘时间会让整片雾瞬移，只能逐帧累加。 */
export class AirTravel {
  private travel: readonly number[] = [0, 0, 0];

  advance(wind: readonly number[], dt: number): readonly number[] {
    this.travel = this.travel.map((value, axis) => value + wind[axis] * dt);
    return this.travel;
  }

  reset(): void {
    this.travel = [0, 0, 0];
  }
}
