import { PricingEngineService, roundToStep } from './pricing-engine.service';
import { BaseFareRule } from './rules/base-fare.rule';
import { SurgeMultiplierRule } from './rules/surge-multiplier.rule';
import { PricingContext } from './interfaces/pricing-context.interface';

const engine = new PricingEngineService(new BaseFareRule(), new SurgeMultiplierRule());

// Moto course : 200 F + 150 F/km + 25 F/min, commission 15 %.
const context = (distanceMeters: number, durationSeconds: number, surgeMultiplier = 1) =>
  ({
    baseFare: 200,
    pricePerKm: 150,
    pricePerMin: 25,
    commissionPercentage: 15,
    distanceMeters,
    durationSeconds,
    surgeMultiplier,
  }) as PricingContext;

describe('PricingEngineService', () => {
  it('arrondit le prix final a 50 F et calcule la commission sur ce prix', () => {
    const result = engine.calculate(context(5000, 900)); // 1325 F avant arrondi
    expect(result.estimatedPrice).toBe(1350);
    expect(result.commissionAmount).toBe(203);
  });

  it('arrondit apres la majoration', () => {
    expect(engine.calculate(context(5000, 900, 1.2)).estimatedPrice).toBe(1600); // 1590 F
  });

  it('arrondit au plus proche, jamais a 0 pour un prix non nul', () => {
    expect(roundToStep(1224)).toBe(1200);
    expect(roundToStep(1237)).toBe(1250);
    expect(roundToStep(10)).toBe(50);
    expect(roundToStep(0)).toBe(0);
  });
});
