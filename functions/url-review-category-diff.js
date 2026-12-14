'use strict';

// Compares Google Business Profile primaryType (Places Pro) with schema.org @type on the site (#5189).
// Labels come from our mapping — never the profile's display name or other Places text.

/** Google primaryType values that do not match PascalCase from snake_case alone. */
const PRIMARY_TO_SCHEMA = {
	automotive_repair: 'AutoRepair',
	bar: 'BarOrPub',
	car_dealer: 'AutoDealer',
	car_rental: 'AutoRental',
	car_wash: 'AutoWash',
	car_repair: 'AutoRepair',
	child_care_agency: 'ChildCare',
	clothing_store: 'ClothingStore',
	coffee_shop: 'CafeOrCoffeeShop',
	dental_clinic: 'Dentist',
	doctor: 'Physician',
	electrician: 'Electrician',
	fast_food_restaurant: 'FoodEstablishment',
	gas_station: 'GasStation',
	general_contractor: 'GeneralContractor',
	grocery_store: 'GroceryStore',
	gym: 'ExerciseGym',
	hair_salon: 'HairSalon',
	beauty_salon: 'BeautySalon',
	hardware_store: 'HardwareStore',
	hvac_contractor: 'HVACBusiness',
	insurance_agency: 'InsuranceAgency',
	lawyer: 'Attorney',
	lodging: 'LodgingBusiness',
	moving_company: 'MovingCompany',
	night_club: 'NightClub',
	pet_store: 'PetStore',
	physiotherapist: 'Physician',
	plumber: 'Plumber',
	real_estate_agency: 'RealEstateAgent',
	restaurant: 'Restaurant',
	shoe_store: 'ShoeStore',
	shopping_mall: 'ShoppingCenter',
	spa: 'DaySpa',
	store: 'Store',
	veterinary_care: 'VeterinaryCare',
};

function cleanType(type) {
	return String(type || '')
		.replace(/^https?:\/\/schema\.org\//i, '')
		.trim();
}

function pascalFromSnake(value) {
	return String(value || '')
		.split('_')
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
		.join('');
}

function schemaFromPrimary(primaryType) {
	const key = String(primaryType || '')
		.trim()
		.toLowerCase();
	if (!key) return '';
	if (PRIMARY_TO_SCHEMA[key]) return PRIMARY_TO_SCHEMA[key];
	return pascalFromSnake(key);
}

function labelForSchema(type) {
	const name = cleanType(type);
	if (!name) return '';
	return name
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.replace(/_/g, ' ')
		.trim();
}

function primaryLabel(primaryType) {
	return labelForSchema(schemaFromPrimary(primaryType));
}

function norm(type) {
	return cleanType(type).toLowerCase();
}

function typesAlign(primaryType, schemaTypes) {
	if (!primaryType || !Array.isArray(schemaTypes) || !schemaTypes.length) return null;
	const mapped = schemaFromPrimary(primaryType);
	if (!mapped) return null;
	const targets = schemaTypes.map(cleanType).filter(Boolean);
	if (!targets.length) return null;
	const mappedNorm = norm(mapped);
	if (targets.some((type) => norm(type) === mappedNorm)) return true;
	if (mappedNorm.length >= 8 && targets.some((type) => norm(type).endsWith(mappedNorm))) return true;
	return false;
}

function siteTypeLabel(schemaTypes) {
	const types = (schemaTypes || []).map(cleanType).filter(Boolean);
	const pick = types[0];
	return pick ? labelForSchema(pick) : '';
}

/** In-memory compare for findings and the soft-preview panel. */
function compare(primaryType, schemaTypes) {
	const aligned = typesAlign(primaryType, schemaTypes);
	const siteType = siteTypeLabel(schemaTypes);
	const mapsLabel = primaryLabel(primaryType);
	if (aligned === null && !mapsLabel && !siteType) return null;
	return {
		aligned,
		siteType: siteType || '',
		siteTypes: (schemaTypes || []).map(cleanType).filter(Boolean).slice(0, 4),
		mapsLabel: mapsLabel || '',
	};
}

function panelFrom(diff) {
	if (!diff || (!diff.mapsLabel && !diff.siteType)) return null;
	return {
		maps: diff.mapsLabel || '',
		site: diff.siteType || '',
		aligned: diff.aligned === true,
	};
}

module.exports = {
	schemaFromPrimary,
	labelForSchema,
	primaryLabel,
	typesAlign,
	compare,
	panelFrom,
};