// The Carbon Reduction report (FR05, UC-19). computeCarbon is a pure function; carbonReport reads the rides and the CURRENT emission factors.
//
// For each completed ride:
//   personKm = actual_km + the kilometres of its passengers        (the driver counts as a person)
//   baseline = personKm  x ef_petrol                               (what the same person-km would emit in petrol cars)
//   actual   = actual_km x ef_<vehicle_type>                       (what the one car really emitted)
//   avoided  = baseline - actual
// Totals add the rides up. co2PerPersonKm = total actual / total personKm, to compare with ef_petrol.
// Emission factors are kg of CO2 per km. All arithmetic is on integers (hundredths of a km x thousandths of a kg) so nothing drifts.
const reportRepo = require('../db/reportRepo');
const settingRepo = require('../db/settingRepo');
const { toMills } = require('./matching');

const centi = km => Math.round(Number(km) * 100);
const kg = units => units / 100000; // hundredths of a km x thousandths of a kg per km = 1/100000 kg

// inputs: rows from reportRepo.carbonInputs. factors: { ef_petrol, ef_hybrid, ef_electric } as the strings stored in the settings.
function computeCarbon(inputs, factors) {
  const petrol = toMills(factors.ef_petrol);
  let sumPerson = 0, sumActualKm = 0, sumPassengerKm = 0, sumBaseline = 0, sumActual = 0;
  const rides = inputs.map(r => {
    const efKey = `ef_${r.vehicleType}`;
    if (factors[efKey] === undefined) throw new RangeError(`No emission factor for vehicle type ${r.vehicleType}`);
    const actualC = centi(r.actualKm), passengersC = centi(r.passengerKm), personC = actualC + passengersC;
    const baselineU = personC * petrol, actualU = actualC * toMills(factors[efKey]);
    sumPerson += personC; sumActualKm += actualC; sumPassengerKm += passengersC; sumBaseline += baselineU; sumActual += actualU;
    return {
      rideId: r.rideId, vehicleType: r.vehicleType, actualKm: actualC / 100, passengerKm: passengersC / 100, personKm: personC / 100,
      baselineKg: kg(baselineU), actualKg: kg(actualU), avoidedKg: kg(baselineU - actualU),
    };
  });
  const co2PerPersonKm = sumPerson > 0 ? sumActual / (sumPerson * 1000) : 0; // kg per person-km
  const petrolFactor = petrol / 1000;
  return {
    rides,
    totals: {
      rides: rides.length, actualKm: sumActualKm / 100, passengerKm: sumPassengerKm / 100, personKm: sumPerson / 100,
      baselineKg: kg(sumBaseline), actualKg: kg(sumActual), avoidedKg: kg(sumBaseline - sumActual),
      co2PerPersonKm, petrolFactor, percentBelowPetrol: sumPerson > 0 && petrolFactor > 0 ? (1 - co2PerPersonKm / petrolFactor) * 100 : 0,
    },
  };
}

// The report for rides completed in [from, to), with the emission factors as they are now.
async function carbonReport(conn, from, to) {
  const [inputs, settings] = await Promise.all([reportRepo.carbonInputs(conn, from, to), settingRepo.getAll(conn)]);
  return computeCarbon(inputs, settings);
}

module.exports = { computeCarbon, carbonReport };
