// Package model holds the stored facts (DESIGN §2.2) and the API request
// bodies. Field names are camelCase in JSON and in DynamoDB attributes
// (DESIGN §1). Storage keys are DynamoDB-only and never appear in API JSON.
package model

import "encoding/json"

// Item types, stored in the `type` attribute (DESIGN §4).
const (
	TypeHoliday     = "holiday"
	TypeMember      = "member"
	TypeAttendee    = "attendee"
	TypeRecipe      = "recipe"
	TypeIngredient  = "ingredient"
	TypeMeal        = "meal"
	TypeStockChange = "stockChange"
	TypeTrip        = "trip"
)

// Sort keys and key prefixes (DESIGN §4).
const (
	HolidayPrefix    = "HOLIDAY#"
	MetaSK           = "META"
	MemberPrefix     = "MEMBER#"
	AttendeePrefix   = "ATTENDEE#"
	UserPrefix       = "USER#"
	CataloguePK      = "CATALOGUE"
	RecipePrefix     = "RECIPE#"
	IngredientPrefix = "INGREDIENT#"
	MealPrefix       = "MEAL#"
	StockPrefix      = "STOCK#"
	TripPrefix       = "TRIP#"
)

// HolidayPK is the partition key of a holiday's items.
func HolidayPK(holidayID string) string { return HolidayPrefix + holidayID }

// Key is an item's primary key.
type Key struct {
	PK string
	SK string
}

// StorageKeys are the key attributes every stored item carries. They are
// kept out of API JSON.
type StorageKeys struct {
	PK   string `json:"-" dynamodbav:"PK"`
	SK   string `json:"-" dynamodbav:"SK"`
	Type string `json:"-" dynamodbav:"type"`
}

// Keys returns the item's storage keys. It is promoted to every item that
// embeds StorageKeys.
func (k *StorageKeys) Keys() *StorageKeys { return k }

// Versioned is the optimistic-concurrency metadata on every stored item.
type Versioned struct {
	Version   int    `json:"version" dynamodbav:"version"`
	UpdatedAt string `json:"updatedAt" dynamodbav:"updatedAt"` // ISO 8601, UTC
	UpdatedBy string `json:"updatedBy" dynamodbav:"updatedBy"` // Cognito sub
}

// Versioning returns the item's version metadata. It is promoted to every
// item that embeds Versioned.
func (v *Versioned) Versioning() *Versioned { return v }

// Holiday is a holiday's META item.
type Holiday struct {
	StorageKeys
	ID        string `json:"id" dynamodbav:"id"`
	Name      string `json:"name" dynamodbav:"name"`
	TimeZone  string `json:"timeZone" dynamodbav:"timeZone"`
	StartDate string `json:"startDate" dynamodbav:"startDate"`
	EndDate   string `json:"endDate" dynamodbav:"endDate"`
	Versioned
}

// SetKeys sets the holiday's storage keys from its ID.
func (h *Holiday) SetKeys() {
	h.StorageKeys = StorageKeys{PK: HolidayPK(h.ID), SK: MetaSK, Type: TypeHoliday}
}

// Member is a user's membership of a holiday. Its GSI keys list the user's
// holidays in `gsi1`.
type Member struct {
	StorageKeys
	GSI1PK  string `json:"-" dynamodbav:"GSI1PK,omitempty"`
	GSI1SK  string `json:"-" dynamodbav:"GSI1SK,omitempty"`
	UserSub string `json:"userSub" dynamodbav:"userSub"`
	Versioned
}

// SetKeys sets the member's storage and GSI keys from its sub.
func (m *Member) SetKeys(holidayID string) {
	m.StorageKeys = StorageKeys{PK: HolidayPK(holidayID), SK: MemberPrefix + m.UserSub, Type: TypeMember}
	m.GSI1PK = UserPrefix + m.UserSub
	m.GSI1SK = HolidayPK(holidayID)
}

// DateRange is an inclusive range of LocalDates, YYYY-MM-DD.
type DateRange struct {
	From string `json:"from" dynamodbav:"from"`
	To   string `json:"to" dynamodbav:"to"`
}

// DietaryNeed is something an attendee can or can't eat (DESIGN §2.1).
type DietaryNeed string

// Dietary needs (DESIGN §2.1).
const (
	DietaryNeedVegetarian        DietaryNeed = "vegetarian"
	DietaryNeedLactoseIntolerant DietaryNeed = "lactose-intolerant"
)

// DietaryNeeds lists every dietary need.
var DietaryNeeds = []DietaryNeed{DietaryNeedVegetarian, DietaryNeedLactoseIntolerant}

// Suitability says how well a recipe suits a dietary need (DESIGN §2.1).
type Suitability string

// Suitabilities (DESIGN §2.1). Adaptable means the recipe's notes say how.
const (
	SuitabilitySuits      Suitability = "suits"
	SuitabilityAdaptable  Suitability = "adaptable"
	SuitabilityUnsuitable Suitability = "unsuitable"
)

// Suitabilities lists every suitability.
var Suitabilities = []Suitability{SuitabilitySuits, SuitabilityAdaptable, SuitabilityUnsuitable}

// Attendee is a person who eats at a holiday, with or without a login. Their
// away dates are the holiday-local date ranges they aren't there, and their
// dietary needs are notes for the cook (DESIGN §2.2). Initials are their
// custom initials, trimmed; none means automatic ones. Their note is a
// person note for everyone planning and cooking, stored trimmed; "" is
// none. An attendee stored before any of these existed has none.
type Attendee struct {
	StorageKeys
	ID           string        `json:"id" dynamodbav:"id"`
	Name         string        `json:"name" dynamodbav:"name"`
	Initials     string        `json:"initials,omitempty" dynamodbav:"initials,omitempty"`
	AwayDates    []DateRange   `json:"awayDates" dynamodbav:"awayDates"`
	DietaryNeeds []DietaryNeed `json:"dietaryNeeds" dynamodbav:"dietaryNeeds"`
	Note         string        `json:"note" dynamodbav:"note,omitempty"`
	Versioned
}

// MarshalJSON writes no away dates or dietary needs as an empty array, never
// null.
func (a Attendee) MarshalJSON() ([]byte, error) {
	type plain Attendee
	p := plain(a)
	p.AwayDates = nonNil(p.AwayDates)
	p.DietaryNeeds = nonNil(p.DietaryNeeds)
	return json.Marshal(p)
}

// SetKeys sets the attendee's storage keys from its ID.
func (a *Attendee) SetKeys(holidayID string) {
	a.StorageKeys = StorageKeys{PK: HolidayPK(holidayID), SK: AttendeePrefix + a.ID, Type: TypeAttendee}
}

// MealSlot places a meal on the planner grid (DESIGN §2.1).
type MealSlot string

// Meal slots, in planner-grid order (DESIGN §2.1).
const (
	MealSlotBreakfast MealSlot = "breakfast"
	MealSlotLunch     MealSlot = "lunch"
	MealSlotDinner    MealSlot = "dinner"
	MealSlotSnacks    MealSlot = "snacks"
	MealSlotOther     MealSlot = "other"
)

// MealSlots lists every meal slot in planner-grid order.
var MealSlots = []MealSlot{MealSlotBreakfast, MealSlotLunch, MealSlotDinner, MealSlotSnacks, MealSlotOther}

// Mealtime is one occasion a meal is eaten, embedded in its meal.
type Mealtime struct {
	ID          string   `json:"id" dynamodbav:"id"`
	At          string   `json:"at" dynamodbav:"at"` // LocalDateTime, YYYY-MM-DDTHH:mm
	AttendeeIDs []string `json:"attendeeIds" dynamodbav:"attendeeIds"`
	// CookIDs are the attendees cooking it: only a label. Stored only when
	// there are any, so a mealtime stored before cooks reads back with none.
	CookIDs []string `json:"cookIds" dynamodbav:"cookIds,omitempty"`
	// HelpYourself marks a mealtime its eaters make themselves: only a label,
	// independent of CookIDs. Stored only when true, so a mealtime stored
	// before it reads back false.
	HelpYourself bool `json:"helpYourself" dynamodbav:"helpYourself,omitempty"`
}

// MarshalJSON writes nil attendee and cook IDs as empty arrays, never null.
func (m Mealtime) MarshalJSON() ([]byte, error) {
	type plain Mealtime
	p := plain(m)
	p.AttendeeIDs = nonNil(p.AttendeeIDs)
	p.CookIDs = nonNil(p.CookIDs)
	return json.Marshal(p)
}

// Meal is a planned meal and its mealtimes, sorted by `at`. RecipeID is nil
// (JSON null) when the meal has no recipe yet.
type Meal struct {
	StorageKeys
	ID        string     `json:"id" dynamodbav:"id"`
	Name      string     `json:"name" dynamodbav:"name"`
	Slot      MealSlot   `json:"slot" dynamodbav:"slot"`
	RecipeID  *string    `json:"recipeId" dynamodbav:"recipeId"`
	Mealtimes []Mealtime `json:"mealtimes" dynamodbav:"mealtimes"`
	Versioned
}

// SetKeys sets the meal's storage keys from its ID.
func (m *Meal) SetKeys(holidayID string) {
	m.StorageKeys = StorageKeys{PK: HolidayPK(holidayID), SK: MealPrefix + m.ID, Type: TypeMeal}
}

// MarshalJSON writes nil mealtimes as an empty array, never null.
func (m Meal) MarshalJSON() ([]byte, error) {
	type plain Meal
	p := plain(m)
	p.Mealtimes = nonNil(p.Mealtimes)
	return json.Marshal(p)
}

// HolidayFacts is a whole holiday as GET /holidays/{holidayId} returns it:
// the engine's HolidayFacts (DESIGN §3) plus the members.
type HolidayFacts struct {
	Holiday      Holiday        `json:"holiday"`
	Attendees    []Attendee     `json:"attendees"`
	Meals        []Meal         `json:"meals"`
	Trips        []ShoppingTrip `json:"trips"`
	StockChanges []StockChange  `json:"stockChanges"`
	Members      []Member       `json:"members"`
}

// MarshalJSON writes nil slices as empty arrays, never null.
func (f HolidayFacts) MarshalJSON() ([]byte, error) {
	type plain HolidayFacts
	p := plain(f)
	p.Attendees = nonNil(p.Attendees)
	p.Meals = nonNil(p.Meals)
	p.Trips = nonNil(p.Trips)
	p.StockChanges = nonNil(p.StockChanges)
	p.Members = nonNil(p.Members)
	return json.Marshal(p)
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

// HolidayInput is the body of PUT /holidays/{holidayId}. Version 0 creates.
type HolidayInput struct {
	Name      string `json:"name"`
	TimeZone  string `json:"timeZone"`
	StartDate string `json:"startDate"`
	EndDate   string `json:"endDate"`
	Version   int    `json:"version"`
}

// AttendeeInput is the body of PUT /holidays/{holidayId}/attendees/{id}.
type AttendeeInput struct {
	Name         string        `json:"name"`
	Initials     string        `json:"initials,omitempty"`
	AwayDates    []DateRange   `json:"awayDates,omitempty"`
	DietaryNeeds []DietaryNeed `json:"dietaryNeeds,omitempty"`
	Note         string        `json:"note" dynamodbav:"note,omitempty"`
	Version      int           `json:"version"`
}

// MemberInput is the body of PUT /holidays/{holidayId}/members/{userSub}.
// Only version 0 (create) is meaningful.
type MemberInput struct {
	Version int `json:"version"`
}

// ShopSection is a section of a shop (DESIGN §2.1).
type ShopSection string

// Shop sections, in the order they appear on a shopping list (DESIGN §2.1).
const (
	ShopSectionProduce    ShopSection = "produce"
	ShopSectionBakery     ShopSection = "bakery"
	ShopSectionMeatFish   ShopSection = "meat-fish"
	ShopSectionDairy      ShopSection = "dairy"
	ShopSectionChilled    ShopSection = "chilled"
	ShopSectionFrozen     ShopSection = "frozen"
	ShopSectionPantry     ShopSection = "pantry"
	ShopSectionDrinks     ShopSection = "drinks"
	ShopSectionHousehold  ShopSection = "household"
	ShopSectionCornerShop ShopSection = "corner-shop"
	ShopSectionOther      ShopSection = "other"
)

// ShopSections lists every shop section in shopping-list order.
var ShopSections = []ShopSection{
	ShopSectionProduce, ShopSectionBakery, ShopSectionMeatFish, ShopSectionDairy, ShopSectionChilled,
	ShopSectionFrozen, ShopSectionPantry, ShopSectionDrinks, ShopSectionHousehold, ShopSectionCornerShop,
	ShopSectionOther,
}

// Ingredient is a catalogue ingredient. Deletes are soft (DESIGN §2.3).
// KeepsDays is how many whole days its stock keeps after the day it's
// added; nil means it keeps.
type Ingredient struct {
	StorageKeys
	ID          string      `json:"id" dynamodbav:"id"`
	Name        string      `json:"name" dynamodbav:"name"`
	Unit        string      `json:"unit" dynamodbav:"unit"`
	ShopSection ShopSection `json:"shopSection" dynamodbav:"shopSection"`
	KeepsDays   *int        `json:"keepsDays,omitempty" dynamodbav:"keepsDays,omitempty"`
	Deleted     bool        `json:"deleted" dynamodbav:"deleted"`
	Versioned
}

// SetKeys sets the ingredient's storage keys from its ID.
func (i *Ingredient) SetKeys() {
	i.StorageKeys = StorageKeys{PK: CataloguePK, SK: IngredientPrefix + i.ID, Type: TypeIngredient}
}

// Deletion returns the ingredient's soft-delete flag.
func (i *Ingredient) Deletion() *bool { return &i.Deleted }

// RecipeLine is one ingredient of a recipe, for the recipe's servings.
type RecipeLine struct {
	IngredientID string  `json:"ingredientId" dynamodbav:"ingredientId"`
	Quantity     float64 `json:"quantity" dynamodbav:"quantity"`
}

// Recipe is a catalogue recipe. Deletes are soft (DESIGN §2.3). Its
// suitability is keyed by dietary need; a need missing from it is not set,
// and a recipe stored before suitability existed has none set. Its tags are
// free text in the order saved; one stored before tags existed has none.
type Recipe struct {
	StorageKeys
	ID          string                      `json:"id" dynamodbav:"id"`
	Name        string                      `json:"name" dynamodbav:"name"`
	Servings    float64                     `json:"servings" dynamodbav:"servings"`
	Lines       []RecipeLine                `json:"lines" dynamodbav:"lines"`
	Notes       string                      `json:"notes" dynamodbav:"notes"`
	Suitability map[DietaryNeed]Suitability `json:"suitability" dynamodbav:"suitability"`
	Tags        []string                    `json:"tags" dynamodbav:"tags"`
	Deleted     bool                        `json:"deleted" dynamodbav:"deleted"`
	Versioned
}

// SetKeys sets the recipe's storage keys from its ID.
func (r *Recipe) SetKeys() {
	r.StorageKeys = StorageKeys{PK: CataloguePK, SK: RecipePrefix + r.ID, Type: TypeRecipe}
}

// Deletion returns the recipe's soft-delete flag.
func (r *Recipe) Deletion() *bool { return &r.Deleted }

// MarshalJSON writes nil lines and tags as empty arrays, and no suitability as an
// empty object, never null.
func (r Recipe) MarshalJSON() ([]byte, error) {
	type plain Recipe
	p := plain(r)
	p.Lines = nonNil(p.Lines)
	p.Tags = nonNil(p.Tags)
	if p.Suitability == nil {
		p.Suitability = map[DietaryNeed]Suitability{}
	}
	return json.Marshal(p)
}

// Catalogue is the whole shared catalogue, as GET /catalogue returns it,
// soft-deleted items included.
type Catalogue struct {
	Recipes     []Recipe     `json:"recipes"`
	Ingredients []Ingredient `json:"ingredients"`
}

// MarshalJSON writes nil slices as empty arrays, never null.
func (c Catalogue) MarshalJSON() ([]byte, error) {
	type plain Catalogue
	p := plain(c)
	p.Recipes = nonNil(p.Recipes)
	p.Ingredients = nonNil(p.Ingredients)
	return json.Marshal(p)
}

// RecipeInput is the body of PUT /catalogue/recipes/{id}. Version 0
// creates; `deleted: false` shows a hidden recipe again.
type RecipeInput struct {
	Name        string                      `json:"name"`
	Servings    float64                     `json:"servings"`
	Lines       []RecipeLine                `json:"lines"`
	Notes       string                      `json:"notes"`
	Suitability map[DietaryNeed]Suitability `json:"suitability,omitempty"`
	Tags        []string                    `json:"tags"`
	Deleted     bool                        `json:"deleted"`
	Version     int                         `json:"version"`
}

// IngredientInput is the body of PUT /catalogue/ingredients/{id}. Version 0
// creates; `deleted: false` shows a hidden ingredient again.
type IngredientInput struct {
	Name        string      `json:"name"`
	Unit        string      `json:"unit"`
	ShopSection ShopSection `json:"shopSection"`
	KeepsDays   *int        `json:"keepsDays,omitempty"`
	Deleted     bool        `json:"deleted"`
	Version     int         `json:"version"`
}

// MealInput is the body of PUT /holidays/{holidayId}/meals/{id}. Version 0
// creates.
type MealInput struct {
	Name      string     `json:"name"`
	Slot      MealSlot   `json:"slot"`
	RecipeID  *string    `json:"recipeId"`
	Mealtimes []Mealtime `json:"mealtimes"`
	Version   int        `json:"version"`
}

// StockChangeKind says what a stock change does (DESIGN §2.2): add and
// remove are manual changes, a purchase is recorded on a trip, and not
// getting is a shopper's decision that an ingredient won't be got, or got any
// further, on a trip.
type StockChangeKind string

// Stock change kinds.
const (
	StockChangeAdd        StockChangeKind = "add"
	StockChangeRemove     StockChangeKind = "remove"
	StockChangePurchase   StockChangeKind = "purchase"
	StockChangeNotGetting StockChangeKind = "notGetting"
)

// StockChangeKinds lists the kinds the API accepts.
var StockChangeKinds = []StockChangeKind{StockChangeAdd, StockChangeRemove, StockChangePurchase, StockChangeNotGetting}

// OnTrip reports whether a kind belongs to a trip (a purchase or not
// getting), so it has a tripId and no at or note.
func (k StockChangeKind) OnTrip() bool {
	return k == StockChangePurchase || k == StockChangeNotGetting
}

// Stored attributes an update can't change (DESIGN §5.2): a stock change's
// kind, and the trip of a purchase or not getting change.
const (
	StockKindAttribute = "kind"
	StockTripAttribute = "tripId"
)

// StockChange is a manual change to stock (food added or removed outside a
// planned trip, at a time of its own), a purchase (bought on a trip, at the
// trip's time) or a not getting change (an ingredient that won't be got on a
// trip) (DESIGN §2.2). Go has no tagged unions, so one struct holds them all:
// a manual change has no tripId, a purchase no at or note, and a not getting
// change no quantity either. Empty fields are omitted; every other kind's
// quantity is positive.
type StockChange struct {
	StorageKeys
	ID           string          `json:"id" dynamodbav:"id"`
	Kind         StockChangeKind `json:"kind" dynamodbav:"kind"`
	TripID       string          `json:"tripId,omitempty" dynamodbav:"tripId,omitempty"` // purchases and not getting only
	At           string          `json:"at,omitempty" dynamodbav:"at,omitempty"`         // manual only; LocalDateTime, YYYY-MM-DDTHH:mm
	IngredientID string          `json:"ingredientId" dynamodbav:"ingredientId"`
	Quantity     float64         `json:"quantity,omitempty" dynamodbav:"quantity,omitempty"` // not for not getting
	Note         string          `json:"note,omitempty" dynamodbav:"note,omitempty"`
	Versioned
}

// SetKeys sets the stock change's storage keys from its ID.
func (s *StockChange) SetKeys(holidayID string) {
	s.StorageKeys = StorageKeys{PK: HolidayPK(holidayID), SK: StockPrefix + s.ID, Type: TypeStockChange}
}

// StockChangeInput is the body of PUT /holidays/{holidayId}/stock-changes/{id}.
// Version 0 creates; an update must keep the kind, and a purchase or not
// getting change its trip.
type StockChangeInput struct {
	Kind         StockChangeKind `json:"kind"`
	TripID       string          `json:"tripId,omitempty"`
	At           string          `json:"at,omitempty"`
	IngredientID string          `json:"ingredientId"`
	Quantity     float64         `json:"quantity"`
	Note         string          `json:"note"`
	Version      int             `json:"version"`
}

// TripStatus says whether a shopping trip has happened (DESIGN §2.2).
type TripStatus string

// Trip statuses.
const (
	TripPlanned TripStatus = "planned"
	TripDone    TripStatus = "done"
)

// ShoppingTrip is a planned or finished shopping trip, covering the shop
// sections listed, in the order they were sent (DESIGN §2.2).
type ShoppingTrip struct {
	StorageKeys
	ID       string        `json:"id" dynamodbav:"id"`
	Name     string        `json:"name" dynamodbav:"name"`
	At       string        `json:"at" dynamodbav:"at"` // LocalDateTime, YYYY-MM-DDTHH:mm
	Sections []ShopSection `json:"sections" dynamodbav:"sections"`
	Status   TripStatus    `json:"status" dynamodbav:"status"`
	Versioned
}

// SetKeys sets the trip's storage keys from its ID.
func (s *ShoppingTrip) SetKeys(holidayID string) {
	s.StorageKeys = StorageKeys{PK: HolidayPK(holidayID), SK: TripPrefix + s.ID, Type: TypeTrip}
}

// MarshalJSON writes nil sections as an empty array, never null.
func (s ShoppingTrip) MarshalJSON() ([]byte, error) {
	type plain ShoppingTrip
	p := plain(s)
	p.Sections = nonNil(p.Sections)
	return json.Marshal(p)
}

// TripInput is the body of PUT /holidays/{holidayId}/trips/{id}. Version 0
// creates.
type TripInput struct {
	Name     string        `json:"name"`
	At       string        `json:"at"`
	Sections []ShopSection `json:"sections"`
	Status   TripStatus    `json:"status"`
	Version  int           `json:"version"`
}
