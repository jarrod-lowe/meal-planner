// Package validate holds the Lambda's semantic checks (DESIGN §5.2). API
// Gateway enforces the schemas first; these repeat the field checks so the
// Lambda never trusts its input, and add the ones a schema can't express.
package validate

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"
	_ "time/tzdata" // provided.al2023 has no zoneinfo
	"unicode"
	"unicode/utf8"

	"github.com/jarrod-lowe/meal-planner/backend/internal/model"
)

// Limits, in characters for text (DESIGN §5.2).
const (
	MaxNameLength  = 100
	MaxUnitLength  = 20
	MaxKeepsDays   = 365
	MaxNotesLength = 10000
	MaxRecipeLines = 200
	MaxRecipeTags  = 10
	MaxTagLength   = 30
	// MaxAttendeeNoteLength applies after trimming.
	MaxAttendeeNoteLength = 500
)

// Error is a validation failure. Its message is safe to return to the
// client in a 400 response.
type Error struct {
	Message string
}

func (e *Error) Error() string { return e.Message }

func errorf(format string, args ...any) error {
	return &Error{Message: fmt.Sprintf(format, args...)}
}

var (
	localDatePattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	idPattern        = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

// Name checks a name is 1–100 characters and not only whitespace.
func Name(field, s string) error { return text(field, s, true, MaxNameLength) }

// OptionalName checks a meal's name (DESIGN §2.2): empty, or otherwise a
// Name. Only "" is nameless; a name of only whitespace is still rejected.
func OptionalName(field, s string) error {
	if s == "" {
		return nil
	}
	return Name(field, s)
}

// text checks s is valid UTF-8 of at most limit characters, and, when
// required, not only whitespace.
func text(field, s string, required bool, limit int) error {
	if !utf8.ValidString(s) {
		return errorf("%s must be valid UTF-8", field)
	}
	if required && strings.TrimSpace(s) == "" {
		return errorf("%s is required", field)
	}
	if n := utf8.RuneCountInString(s); n > limit {
		return errorf("%s must be at most %d characters", field, limit)
	}
	return nil
}

// LocalDate checks s is a real calendar date written YYYY-MM-DD.
func LocalDate(field, s string) error {
	if !localDatePattern.MatchString(s) {
		return errorf("%s must be a date in the form YYYY-MM-DD", field)
	}
	if _, err := time.Parse(time.DateOnly, s); err != nil {
		return errorf("%s is not a real date", field)
	}
	return nil
}

// DateRange checks start is on or before end. Both must already be valid
// local dates, which sort lexically.
func DateRange(start, end string) error {
	if start > end {
		return errorf("startDate must be on or before endDate")
	}
	return nil
}

// TimeZone checks s is an IANA time zone name.
func TimeZone(field, s string) error {
	// LoadLocation treats "" as UTC and "Local" as the host's zone; neither
	// is a name the holiday should store.
	if s == "" || s == "Local" || strings.HasPrefix(s, "/") {
		return errorf("%s must be an IANA time zone name", field)
	}
	if _, err := time.LoadLocation(s); err != nil {
		return errorf("%s must be an IANA time zone name", field)
	}
	return nil
}

// ID checks s is a lowercase hyphenated UUID (any version).
func ID(field, s string) error {
	if !idPattern.MatchString(s) {
		return errorf("%s must be a lowercase UUID", field)
	}
	return nil
}

// Version checks a request's version is not negative.
func Version(v int) error {
	if v < 0 {
		return errorf("version must not be negative")
	}
	return nil
}

// HolidayInput checks the body of PUT /holidays/{holidayId}.
func HolidayInput(in model.HolidayInput) error {
	return first(
		Name("name", in.Name),
		TimeZone("timeZone", in.TimeZone),
		LocalDate("startDate", in.StartDate),
		LocalDate("endDate", in.EndDate),
		func() error {
			// Only meaningful once both dates are valid.
			if LocalDate("startDate", in.StartDate) != nil || LocalDate("endDate", in.EndDate) != nil {
				return nil
			}
			return DateRange(in.StartDate, in.EndDate)
		}(),
		Version(in.Version),
	)
}

// AttendeeInput checks the body of PUT /holidays/{holidayId}/attendees/{id}.
func AttendeeInput(in model.AttendeeInput) error {
	if err := first(Name("name", in.Name), Version(in.Version)); err != nil {
		return err
	}
	return first(Initials(in.Initials), awayDates(in.AwayDates), dietaryNeeds(in.DietaryNeeds),
		text("note", strings.TrimSpace(in.Note), false, MaxAttendeeNoteLength))
}

// Initials checks an attendee's custom initials (DESIGN §2.2): after trimming,
// blank (automatic initials), or 1 or 2 letters or digits in any script.
func Initials(s string) error {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	if !utf8.ValidString(s) || utf8.RuneCountInString(s) > 2 {
		return errorf("initials must be 1 or 2 letters or digits")
	}
	for _, r := range s {
		if !unicode.IsLetter(r) && !unicode.IsNumber(r) {
			return errorf("initials must be 1 or 2 letters or digits")
		}
	}
	return nil
}

// DietaryNeed checks n is one of the fixed dietary needs (DESIGN §2.1).
func DietaryNeed(field string, n model.DietaryNeed) error {
	if !slices.Contains(model.DietaryNeeds, n) {
		return errorf("%s must be a known dietary need", field)
	}
	return nil
}

// dietaryNeeds checks each need is known, and none repeated.
func dietaryNeeds(needs []model.DietaryNeed) error {
	for i, n := range needs {
		field := fmt.Sprintf("dietaryNeeds[%d]", i)
		if err := DietaryNeed(field, n); err != nil {
			return err
		}
		if slices.Contains(needs[:i], n) {
			return errorf("%s repeats an earlier need", field)
		}
	}
	return nil
}

// MaxAwayDates is the most date ranges an attendee can be away for.
const MaxAwayDates = 50

// awayDates checks each range is two real dates, the second on or after the
// first, and none repeated. Ranges may overlap, and may fall outside the
// holiday.
func awayDates(ranges []model.DateRange) error {
	if len(ranges) > MaxAwayDates {
		return errorf("awayDates must have at most %d entries", MaxAwayDates)
	}
	for i, r := range ranges {
		field := fmt.Sprintf("awayDates[%d]", i)
		if err := first(LocalDate(field+".from", r.From), LocalDate(field+".to", r.To)); err != nil {
			return err
		}
		if r.To < r.From {
			return errorf("%s.to must be on or after %s.from", field, field)
		}
		if slices.Contains(ranges[:i], r) {
			return errorf("%s repeats an earlier range", field)
		}
	}
	return nil
}

// MemberInput checks the body of PUT /holidays/{holidayId}/members/{userSub}.
// A member has nothing to update, so only a create (version 0) is valid.
func MemberInput(in model.MemberInput) error {
	if in.Version != 0 {
		return errorf("version must be 0: members can only be added")
	}
	return nil
}

// Positive checks a number is finite and greater than zero.
func Positive(field string, v float64) error {
	if math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 {
		return errorf("%s must be greater than 0", field)
	}
	return nil
}

// ShopSection checks s is one of the fixed shop sections (DESIGN §2.1).
func ShopSection(field string, s model.ShopSection) error {
	if !slices.Contains(model.ShopSections, s) {
		return errorf("%s must be a known shop section", field)
	}
	return nil
}

// keepsDays checks an ingredient's keep time, when it has one: a whole
// number of days from 0 to MaxKeepsDays (DESIGN §2.2).
func keepsDays(d *int) error {
	if d != nil && (*d < 0 || *d > MaxKeepsDays) {
		return errorf("keepsDays must be from 0 to %d", MaxKeepsDays)
	}
	return nil
}

// IngredientInput checks the body of PUT /catalogue/ingredients/{id}.
func IngredientInput(in model.IngredientInput) error {
	return first(
		Name("name", in.Name),
		text("unit", in.Unit, true, MaxUnitLength),
		ShopSection("shopSection", in.ShopSection),
		keepsDays(in.KeepsDays),
		Version(in.Version),
	)
}

// RecipeInput checks the body of PUT /catalogue/recipes/{id}. A recipe may
// have no lines, and each ingredient may appear in only one line. Whether
// the ingredients exist isn't checked (DESIGN §5.2). Tags are checked after
// trimming, as they are stored.
func RecipeInput(in model.RecipeInput) error {
	if err := first(
		Name("name", in.Name),
		Positive("servings", in.Servings),
		text("notes", in.Notes, false, MaxNotesLength),
		Version(in.Version),
	); err != nil {
		return err
	}
	if len(in.Lines) > MaxRecipeLines {
		return errorf("lines must have at most %d entries", MaxRecipeLines)
	}
	seen := make(map[string]bool, len(in.Lines))
	for i, line := range in.Lines {
		if err := first(
			ID(fmt.Sprintf("lines[%d].ingredientId", i), line.IngredientID),
			Positive(fmt.Sprintf("lines[%d].quantity", i), line.Quantity),
		); err != nil {
			return err
		}
		if seen[line.IngredientID] {
			return errorf("lines[%d] repeats an ingredient: each may appear in only one line", i)
		}
		seen[line.IngredientID] = true
	}
	return first(suitability(in.Suitability), tags(in.Tags))
}

// suitability checks each key is a known dietary need, and each value a
// known suitability. A need left out is not set.
func suitability(s map[model.DietaryNeed]model.Suitability) error {
	needs := make([]model.DietaryNeed, 0, len(s))
	for need := range s {
		needs = append(needs, need)
	}
	slices.Sort(needs) // the same error for the same input
	for _, need := range needs {
		field := "suitability." + string(need)
		if err := DietaryNeed(field, need); err != nil {
			return err
		}
		if !slices.Contains(model.Suitabilities, s[need]) {
			return errorf("%s must be suits, adaptable or unsuitable", field)
		}
	}
	return nil
}

// tags checks a recipe has at most 10 tags, each 1–30 characters after
// trimming, and no two the same ignoring case.
func tags(t []string) error {
	if len(t) > MaxRecipeTags {
		return errorf("tags must have at most %d entries", MaxRecipeTags)
	}
	seen := make(map[string]bool, len(t))
	for i, tag := range t {
		field := fmt.Sprintf("tags[%d]", i)
		tag = strings.TrimSpace(tag)
		if err := text(field, tag, true, MaxTagLength); err != nil {
			return err
		}
		key := strings.ToLower(tag)
		if seen[key] {
			return errorf("%s repeats an earlier tag, ignoring case", field)
		}
		seen[key] = true
	}
	return nil
}

func first(errs ...error) error {
	for _, err := range errs {
		if err != nil {
			return err
		}
	}
	return nil
}

// Meal limits (DESIGN §5.2).
const (
	MaxMealtimes         = 100
	MaxMealtimeAttendees = 100
	MaxMealtimeCooks     = 100
)

var localDateTimePattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$`)

// localDateTimeLayout is a LocalDateTime: YYYY-MM-DDTHH:mm (DESIGN §1).
const localDateTimeLayout = "2006-01-02T15:04"

// LocalDateTime checks s is a real date and time written YYYY-MM-DDTHH:mm.
func LocalDateTime(field, s string) error {
	if !localDateTimePattern.MatchString(s) {
		return errorf("%s must be a date and time in the form YYYY-MM-DDTHH:mm", field)
	}
	if _, err := time.Parse(localDateTimeLayout, s); err != nil {
		return errorf("%s is not a real date and time", field)
	}
	return nil
}

// MealSlot checks s is one of the fixed meal slots (DESIGN §2.1).
func MealSlot(field string, s model.MealSlot) error {
	if !slices.Contains(model.MealSlots, s) {
		return errorf("%s must be a known meal slot", field)
	}
	return nil
}

// MealInput checks the body of PUT /holidays/{holidayId}/meals/{id}. Its
// name may be empty.
// Mealtime IDs must be unique within the meal, and attendee and cook IDs
// within each mealtime. Whether the recipe, attendees and cooks exist isn't
// checked (DESIGN §5.2).
func MealInput(in model.MealInput) error {
	if err := first(
		OptionalName("name", in.Name),
		MealSlot("slot", in.Slot),
		Version(in.Version),
	); err != nil {
		return err
	}
	if in.RecipeID != nil {
		if err := ID("recipeId", *in.RecipeID); err != nil {
			return err
		}
	}
	if len(in.Mealtimes) == 0 || len(in.Mealtimes) > MaxMealtimes {
		return errorf("mealtimes must have 1 to %d entries", MaxMealtimes)
	}
	seen := make(map[string]bool, len(in.Mealtimes))
	for i, mt := range in.Mealtimes {
		field := fmt.Sprintf("mealtimes[%d]", i)
		if err := first(ID(field+".id", mt.ID), LocalDateTime(field+".at", mt.At)); err != nil {
			return err
		}
		if seen[mt.ID] {
			return errorf("%s repeats a mealtime ID", field)
		}
		seen[mt.ID] = true
		if err := attendeeIDs(field+".attendeeIds", mt.AttendeeIDs); err != nil {
			return err
		}
		if err := cookIDs(field+".cookIds", mt.CookIDs); err != nil {
			return err
		}
	}
	return nil
}

// attendeeIDs checks a mealtime's attendee IDs are unique UUIDs, at most
// MaxMealtimeAttendees of them.
func attendeeIDs(field string, ids []string) error {
	return uniqueIDs(field, ids, MaxMealtimeAttendees, "an attendee")
}

// cookIDs checks a mealtime's cook IDs as attendeeIDs does, at most
// MaxMealtimeCooks of them. A cook need not be eating.
func cookIDs(field string, ids []string) error {
	return uniqueIDs(field, ids, MaxMealtimeCooks, "a cook")
}

// uniqueIDs checks ids are unique UUIDs, at most max of them; what names one
// in the message for a repeat.
func uniqueIDs(field string, ids []string, max int, what string) error {
	if len(ids) > max {
		return errorf("%s must have at most %d entries", field, max)
	}
	seen := make(map[string]bool, len(ids))
	for j, id := range ids {
		f := fmt.Sprintf("%s[%d]", field, j)
		if err := ID(f, id); err != nil {
			return err
		}
		if seen[id] {
			return errorf("%s repeats %s", f, what)
		}
		seen[id] = true
	}
	return nil
}

// StockChangeKind checks k is a kind the API accepts: add, remove, purchase
// or notGetting.
func StockChangeKind(field string, k model.StockChangeKind) error {
	if !slices.Contains(model.StockChangeKinds, k) {
		return errorf("%s must be add, remove, purchase or notGetting", field)
	}
	return nil
}

// StockChangeInput checks the body of PUT
// /holidays/{holidayId}/stock-changes/{id}, by kind. A manual change has a
// real `at`, an optional note and no tripId; a purchase has a tripId and
// takes its trip's time, so it has no `at` or note; a not getting change is
// a purchase's shape with no quantity. Whether the ingredient or trip exists
// isn't checked (DESIGN §5.2), nor whether an update keeps the kind or trip:
// the store's condition does that.
func StockChangeInput(in model.StockChangeInput) error {
	if err := StockChangeKind("kind", in.Kind); err != nil {
		return err
	}
	var byKind error
	switch in.Kind {
	case model.StockChangePurchase:
		byKind = purchaseFields(in)
	case model.StockChangeNotGetting:
		byKind = notGettingFields(in)
	default:
		byKind = manualStockChangeFields(in)
	}
	quantity := Positive("quantity", in.Quantity)
	if in.Kind == model.StockChangeNotGetting {
		quantity = nil
	}
	return first(
		byKind,
		ID("ingredientId", in.IngredientID),
		quantity,
		Version(in.Version),
	)
}

// manualStockChangeFields checks the fields only a manual change has.
func manualStockChangeFields(in model.StockChangeInput) error {
	if in.TripID != "" {
		return errorf("tripId is only for purchases")
	}
	return first(
		LocalDateTime("at", in.At),
		text("note", in.Note, false, MaxNotesLength),
	)
}

// purchaseFields checks the fields only a purchase has.
func purchaseFields(in model.StockChangeInput) error {
	if in.At != "" || in.Note != "" {
		return errorf("a purchase takes its trip's time")
	}
	return ID("tripId", in.TripID)
}

// notGettingFields checks a not getting change: a trip, and no quantity, at
// or note.
func notGettingFields(in model.StockChangeInput) error {
	if in.Quantity != 0 {
		return errorf("not getting takes no quantity")
	}
	if in.At != "" || in.Note != "" {
		return errorf("not getting takes its trip's time")
	}
	return ID("tripId", in.TripID)
}

// TripInput checks the body of PUT /holidays/{holidayId}/trips/{id}. A trip
// covers at least one shop section, none repeated, kept in the order sent, and
// is planned or done.
func TripInput(in model.TripInput) error {
	if err := first(
		Name("name", in.Name),
		LocalDateTime("at", in.At),
		Version(in.Version),
	); err != nil {
		return err
	}
	if in.Status != model.TripPlanned && in.Status != model.TripDone {
		return errorf("status must be planned or done")
	}
	if len(in.Sections) == 0 || len(in.Sections) > len(model.ShopSections) {
		return errorf("sections must have 1 to %d entries", len(model.ShopSections))
	}
	seen := make(map[model.ShopSection]bool, len(in.Sections))
	for i, s := range in.Sections {
		field := fmt.Sprintf("sections[%d]", i)
		if err := ShopSection(field, s); err != nil {
			return err
		}
		if seen[s] {
			return errorf("%s repeats a shop section", field)
		}
		seen[s] = true
	}
	return nil
}
