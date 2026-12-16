/** Becoming and staying a driver (backend phases B8 and B9; FR01, FR13, UC-ER-15, UC-ER-18): the application, a renewal of the licences, a vehicle change. */
import { File } from "expo-file-system";
import { ApiError, apiRequest } from "./client";
import type { components } from "./generated/schema";

export type DriverProfile = components["schemas"]["DriverProfile"];
type DriverDocument = components["schemas"]["DriverDocument"];
export type DriverDocumentType = DriverDocument["type"];

/** The vehicle fields every form asks for (the backend's names). */
export type VehicleInput = {
  plateNumber: string;
  vehicleModel: string;
  vehicleColor: string;
  vehicleType: "electric" | "hybrid";
  seatCapacity: number;
};

/** A document the user chose: a file:// address on the phone, and the licence's expiry date ("YYYY-MM-DD") when it has one. */
type Upload = { uri: string };

/** The driver profile, or null when the user never applied (the backend answers NOT_A_DRIVER). */
export async function getDriverProfile(): Promise<DriverProfile | null> {
  try {
    return (await apiRequest("get", "/driver/profile")).data;
  } catch (error) {
    if (error instanceof ApiError && error.code === "NOT_A_DRIVER") return null;
    throw error;
  }
}

function addVehicle(form: FormData, vehicle: VehicleInput) {
  form.append("plateNumber", vehicle.plateNumber);
  form.append("vehicleModel", vehicle.vehicleModel);
  form.append("vehicleColor", vehicle.vehicleColor);
  form.append("vehicleType", vehicle.vehicleType);
  form.append("seatCapacity", String(vehicle.seatCapacity));
}

const addFile = (form: FormData, name: string, upload: Upload) => form.append(name, new File(upload.uri) as unknown as Blob);

/** The first application, or a new one after a rejection. Needs both licences with their expiry dates, the insurance and the terms. */
export async function applyAsDriver(input: {
  vehicle: VehicleInput;
  drivingLicence: Upload;
  drivingLicenceExpiry: string;
  vehicleLicence: Upload;
  vehicleLicenceExpiry: string;
  insurance: Upload;
}): Promise<DriverProfile> {
  const form = new FormData();
  addVehicle(form, input.vehicle);
  form.append("drivingLicenceExpiry", input.drivingLicenceExpiry);
  form.append("vehicleLicenceExpiry", input.vehicleLicenceExpiry);
  form.append("acceptTerms", "true");
  addFile(form, "drivingLicence", input.drivingLicence);
  addFile(form, "vehicleLicence", input.vehicleLicence);
  addFile(form, "insurance", input.insurance);
  return (await apiRequest("post", "/driver/application", { form })).data;
}

/** Renewed licences (one or both, each with its new expiry date) for an approved or a suspended driver. */
export async function renewDocuments(input: {
  drivingLicence?: { upload: Upload; expiry: string };
  vehicleLicence?: { upload: Upload; expiry: string };
}): Promise<DriverProfile> {
  const form = new FormData();
  if (input.drivingLicence) {
    form.append("drivingLicenceExpiry", input.drivingLicence.expiry);
    addFile(form, "drivingLicence", input.drivingLicence.upload);
  }
  if (input.vehicleLicence) {
    form.append("vehicleLicenceExpiry", input.vehicleLicence.expiry);
    addFile(form, "vehicleLicence", input.vehicleLicence.upload);
  }
  return (await apiRequest("post", "/driver/renewal", { form })).data;
}

/** A new vehicle for an approved driver: its details, the vehicle licence with its expiry date, and the insurance. */
export async function changeVehicle(input: { vehicle: VehicleInput; vehicleLicence: Upload; vehicleLicenceExpiry: string; insurance: Upload }): Promise<DriverProfile> {
  const form = new FormData();
  addVehicle(form, input.vehicle);
  form.append("vehicleLicenceExpiry", input.vehicleLicenceExpiry);
  addFile(form, "vehicleLicence", input.vehicleLicence);
  addFile(form, "insurance", input.insurance);
  return (await apiRequest("post", "/driver/vehicle-change", { form })).data;
}
