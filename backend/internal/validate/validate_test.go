package validate

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"testing"

	"github.com/jarrod-lowe/meal-planner/backend/internal/model"
)

func check(t *testing.T, err error, wantErr bool) {
	t.Helper()
	if wantErr {
		var verr *Error
		if !errors.As(err, &verr) {
			t.Fatalf("error = %v, want a *validate.Error", err)
		}
		if verr.Message == "" || verr.Error() != verr.Message {
			t.Errorf("error message = %q", verr.Message)
		}
		return
	}
	if err != nil {
		t.Fatalf("error = %v, want nil", err)
	}
}

func TestName(t *testing.T) {
	tests := []struct {
		name    string
		in      string
		wantErr bool
	}{
		{name: "one character", in: "a"},
		{name: "100 characters", in: strings.Repeat("a", 100)},
		{name: "100 multi-byte characters", in: strings.Repeat("é", 100)},
		{name: "inner spaces", in: "Summer at the bach"},
		{name: "empty", in: "", wantErr: true},
		{name: "only whitespace", in: " \t ", wantErr: true},
		{name: "101 characters", in: strings.Repeat("a", 101), wantErr: true},
		{name: "101 multi-byte characters", in: strings.Repeat("é", 101), wantErr: true},
		{name: "invalid UTF-8", in: "\xff", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			check(t, Name("name", tt.in), tt.wantErr)
		})
	}
}

func TestOptionalName(t *testing.T) {
	tests := []struct {
		name    string
		in      string
		wantErr bool
	}{
		{name: "empty", in: ""},
		{name: "one character", in: "a"},
		{name: "100 characters", in: strings.Repeat("a", 100)},
		{name: "100 multi-byte characters", in: strings.Repeat("é", 100)},
		{name: "only whitespace", in: "   ", wantErr: true},
		{name: "101 characters", in: strings.Repeat("a", 101), wantErr: true},
		{name: "invalid UTF-8", in: "\xff", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			check(t, OptionalName("name", tt.in), tt.wantErr)
		})
	}
}

func TestLocalDate(t *testing.T) {
	tests := []struct {
		in      string
		wantErr bool
	}{
		{in: "2026-12-25"},
		{in: "2028-02-29"},
		{in: "0001-01-01"},
		{in: "2026-02-29", wantErr: true},
		{in: "2026-13-01", wantErr: true},
		{in: "2026-00-10", wantErr: true},
		{in: "2026-04-31", wantErr: true},
		{in: "2026-1-01", wantErr: true},
		{in: "26-01-01", wantErr: true},
		{in: "2026-01-01T00:00", wantErr: true},
		{in: " 2026-01-01", wantErr: true},
		{in: "", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			check(t, LocalDate("startDate", tt.in), tt.wantErr)
		})
	}
}

func TestDateRange(t *testing.T) {
	tests := []struct {
		name       string
		start, end string
		wantErr    bool
	}{
		{name: "same day", start: "2026-01-01", end: "2026-01-01"},
		{name: "ordered", start: "2026-12-31", end: "2027-01-01"},
		{name: "reversed", start: "2026-01-02", end: "2026-01-01", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			check(t, DateRange(tt.start, tt.end), tt.wantErr)
		})
	}
}

func TestTimeZone(t *testing.T) {
	tests := []struct {
		in      string
		wantErr bool
	}{
		{in: "Pacific/Auckland"},
		{in: "Australia/Sydney"},
		{in: "America/Argentina/Buenos_Aires"},
		{in: "UTC"},
		{in: "", wantErr: true},
		{in: "Local", wantErr: true},
		{in: "Pacific/Atlantis", wantErr: true},
		{in: "../etc/passwd", wantErr: true},
		{in: "/etc/localtime", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			check(t, TimeZone("timeZone", tt.in), tt.wantErr)
		})
	}
}

func TestID(t *testing.T) {
	tests := []struct {
		in      string
		wantErr bool
	}{
		{in: "01936b2e-7f1a-7c3d-8e4f-0123456789ab"},
		{in: "550e8400-e29b-41d4-a716-446655440000"},
		{in: "00000000-0000-0000-0000-000000000000"},
		{in: "01936B2E-7F1A-7C3D-8E4F-0123456789AB", wantErr: true},
		{in: "01936b2e7f1a7c3d8e4f0123456789ab", wantErr: true},
		{in: "01936b2e-7f1a-7c3d-8e4f-0123456789a", wantErr: true},
		{in: "01936b2e-7f1a-7c3d-8e4f-0123456789abc", wantErr: true},
		{in: "g1936b2e-7f1a-7c3d-8e4f-0123456789ab", wantErr: true},
		{in: "", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			check(t, ID("id", tt.in), tt.wantErr)
		})
	}
}

func TestVersion(t *testing.T) {
	check(t, Version(0), false)
	check(t, Version(7), false)
	check(t, Version(-1), true)
}

func TestHolidayInput(t *testing.T) {
	good := model.HolidayInput{Name: "Summer", TimeZone: "Pacific/Auckland", StartDate: "2026-12-20", EndDate: "2027-01-05", Version: 0}
	tests := []struct {
		name    string
		mutate  func(*model.HolidayInput)
		wantErr bool
	}{
		{name: "valid", mutate: func(*model.HolidayInput) {}},
		{name: "empty name", mutate: func(in *model.HolidayInput) { in.Name = "" }, wantErr: true},
		{name: "bad time zone", mutate: func(in *model.HolidayInput) { in.TimeZone = "Nowhere/Land" }, wantErr: true},
		{name: "bad start", mutate: func(in *model.HolidayInput) { in.StartDate = "2026-02-30" }, wantErr: true},
		{name: "bad end", mutate: func(in *model.HolidayInput) { in.EndDate = "x" }, wantErr: true},
		{name: "end before start", mutate: func(in *model.HolidayInput) { in.EndDate = "2026-12-19" }, wantErr: true},
		{name: "negative version", mutate: func(in *model.HolidayInput) { in.Version = -1 }, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good
			tt.mutate(&in)
			check(t, HolidayInput(in), tt.wantErr)
		})
	}
}

func TestAttendeeInput(t *testing.T) {
	check(t, AttendeeInput(model.AttendeeInput{Name: "Sam", Version: 2}), false)
	check(t, AttendeeInput(model.AttendeeInput{Name: " ", Version: 2}), true)
	check(t, AttendeeInput(model.AttendeeInput{Name: "", Version: 2}), true)
	check(t, AttendeeInput(model.AttendeeInput{Name: "Sam", Version: -1}), true)
}

func TestMemberInput(t *testing.T) {
	check(t, MemberInput(model.MemberInput{Version: 0}), false)
	check(t, MemberInput(model.MemberInput{Version: 1}), true)
	check(t, MemberInput(model.MemberInput{Version: -1}), true)
}

const (
	ing1 = "01936b2e-7f1a-7c3d-8e4f-000000000001"
	ing2 = "01936b2e-7f1a-7c3d-8e4f-000000000002"
)

func TestIngredientInput(t *testing.T) {
	good := model.IngredientInput{Name: "Sugar", Unit: "g", ShopSection: model.ShopSectionPantry, Version: 0}
	tests := []struct {
		name    string
		mutate  func(*model.IngredientInput)
		wantErr bool
	}{
		{name: "valid", mutate: func(*model.IngredientInput) {}},
		{name: "deleted, at a version", mutate: func(in *model.IngredientInput) { in.Deleted, in.Version = true, 3 }},
		{name: "100-character name", mutate: func(in *model.IngredientInput) { in.Name = strings.Repeat("é", 100) }},
		{name: "101-character name", mutate: func(in *model.IngredientInput) { in.Name = strings.Repeat("é", 101) }, wantErr: true},
		{name: "empty name", mutate: func(in *model.IngredientInput) { in.Name = "" }, wantErr: true},
		{name: "blank name", mutate: func(in *model.IngredientInput) { in.Name = "  " }, wantErr: true},
		{name: "1-character unit", mutate: func(in *model.IngredientInput) { in.Unit = "l" }},
		{name: "20-character unit", mutate: func(in *model.IngredientInput) { in.Unit = strings.Repeat("ü", 20) }},
		{name: "21-character unit", mutate: func(in *model.IngredientInput) { in.Unit = strings.Repeat("ü", 21) }, wantErr: true},
		{name: "empty unit", mutate: func(in *model.IngredientInput) { in.Unit = "" }, wantErr: true},
		{name: "blank unit", mutate: func(in *model.IngredientInput) { in.Unit = " " }, wantErr: true},
		{name: "invalid UTF-8 unit", mutate: func(in *model.IngredientInput) { in.Unit = "\xff" }, wantErr: true},
		{name: "first shop section", mutate: func(in *model.IngredientInput) { in.ShopSection = "produce" }},
		{name: "last shop section", mutate: func(in *model.IngredientInput) { in.ShopSection = "other" }},
		{name: "chilled shop section", mutate: func(in *model.IngredientInput) { in.ShopSection = "chilled" }},
		{name: "corner-shop shop section", mutate: func(in *model.IngredientInput) { in.ShopSection = "corner-shop" }},
		{name: "unknown shop section", mutate: func(in *model.IngredientInput) { in.ShopSection = "garden" }, wantErr: true},
		{name: "wrong-case shop section", mutate: func(in *model.IngredientInput) { in.ShopSection = "Pantry" }, wantErr: true},
		{name: "empty shop section", mutate: func(in *model.IngredientInput) { in.ShopSection = "" }, wantErr: true},
		{name: "negative version", mutate: func(in *model.IngredientInput) { in.Version = -1 }, wantErr: true},
		{name: "no keep time", mutate: func(in *model.IngredientInput) { in.KeepsDays = nil }},
		{name: "keeps 0 days", mutate: func(in *model.IngredientInput) { in.KeepsDays = days(0) }},
		{name: "keeps 365 days", mutate: func(in *model.IngredientInput) { in.KeepsDays = days(365) }},
		{name: "keeps -1 days", mutate: func(in *model.IngredientInput) { in.KeepsDays = days(-1) }, wantErr: true},
		{name: "keeps 366 days", mutate: func(in *model.IngredientInput) { in.KeepsDays = days(366) }, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good
			tt.mutate(&in)
			check(t, IngredientInput(in), tt.wantErr)
		})
	}
}

func days(n int) *int { return &n }

func TestRecipeInput(t *testing.T) {
	good := func() model.RecipeInput {
		return model.RecipeInput{Name: "Pancakes", Servings: 4, Notes: "Mix.", Version: 0,
			Lines: []model.RecipeLine{{IngredientID: ing1, Quantity: 2}, {IngredientID: ing2, Quantity: 0.5}}}
	}
	lines := func(n int) []model.RecipeLine {
		out := make([]model.RecipeLine, n)
		for i := range out {
			out[i] = model.RecipeLine{IngredientID: fmt.Sprintf("01936b2e-7f1a-7c3d-8e4f-%012x", i+1), Quantity: 1}
		}
		return out
	}
	tests := []struct {
		name    string
		mutate  func(*model.RecipeInput)
		wantErr bool
	}{
		{name: "valid", mutate: func(*model.RecipeInput) {}},
		{name: "deleted, at a version", mutate: func(in *model.RecipeInput) { in.Deleted, in.Version = true, 5 }},
		{name: "no lines", mutate: func(in *model.RecipeInput) { in.Lines = nil }},
		{name: "empty lines", mutate: func(in *model.RecipeInput) { in.Lines = []model.RecipeLine{} }},
		{name: "200 lines", mutate: func(in *model.RecipeInput) { in.Lines = lines(200) }},
		{name: "201 lines", mutate: func(in *model.RecipeInput) { in.Lines = lines(201) }, wantErr: true},
		{name: "100-character name", mutate: func(in *model.RecipeInput) { in.Name = strings.Repeat("a", 100) }},
		{name: "101-character name", mutate: func(in *model.RecipeInput) { in.Name = strings.Repeat("a", 101) }, wantErr: true},
		{name: "empty name", mutate: func(in *model.RecipeInput) { in.Name = "" }, wantErr: true},
		{name: "blank name", mutate: func(in *model.RecipeInput) { in.Name = "\t" }, wantErr: true},
		{name: "empty notes", mutate: func(in *model.RecipeInput) { in.Notes = "" }},
		{name: "10,000-character notes", mutate: func(in *model.RecipeInput) { in.Notes = strings.Repeat("é", 10000) }},
		{name: "10,001-character notes", mutate: func(in *model.RecipeInput) { in.Notes = strings.Repeat("é", 10001) }, wantErr: true},
		{name: "invalid UTF-8 notes", mutate: func(in *model.RecipeInput) { in.Notes = "\xff" }, wantErr: true},
		{name: "fractional servings", mutate: func(in *model.RecipeInput) { in.Servings = 0.5 }},
		{name: "zero servings", mutate: func(in *model.RecipeInput) { in.Servings = 0 }, wantErr: true},
		{name: "negative servings", mutate: func(in *model.RecipeInput) { in.Servings = -1 }, wantErr: true},
		{name: "infinite servings", mutate: func(in *model.RecipeInput) { in.Servings = math.Inf(1) }, wantErr: true},
		{name: "NaN servings", mutate: func(in *model.RecipeInput) { in.Servings = math.NaN() }, wantErr: true},
		{name: "tiny quantity", mutate: func(in *model.RecipeInput) { in.Lines[0].Quantity = 0.001 }},
		{name: "zero quantity", mutate: func(in *model.RecipeInput) { in.Lines[1].Quantity = 0 }, wantErr: true},
		{name: "negative quantity", mutate: func(in *model.RecipeInput) { in.Lines[0].Quantity = -2 }, wantErr: true},
		{name: "infinite quantity", mutate: func(in *model.RecipeInput) { in.Lines[0].Quantity = math.Inf(1) }, wantErr: true},
		{name: "NaN quantity", mutate: func(in *model.RecipeInput) { in.Lines[0].Quantity = math.NaN() }, wantErr: true},
		{name: "bad ingredient ID", mutate: func(in *model.RecipeInput) { in.Lines[1].IngredientID = "sugar" }, wantErr: true},
		{name: "empty ingredient ID", mutate: func(in *model.RecipeInput) { in.Lines[0].IngredientID = "" }, wantErr: true},
		{name: "repeated ingredient", mutate: func(in *model.RecipeInput) { in.Lines[1].IngredientID = ing1 }, wantErr: true},
		{name: "negative version", mutate: func(in *model.RecipeInput) { in.Version = -1 }, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good()
			tt.mutate(&in)
			check(t, RecipeInput(in), tt.wantErr)
		})
	}
}

func TestRecipeInputMessages(t *testing.T) {
	in := model.RecipeInput{Name: "P", Servings: 1, Lines: []model.RecipeLine{{IngredientID: ing1, Quantity: 1}, {IngredientID: ing1, Quantity: 2}}}
	err := RecipeInput(in)
	if err == nil || !strings.Contains(err.Error(), "lines[1]") {
		t.Errorf("error = %v, want it to name lines[1]", err)
	}
	in.Lines = []model.RecipeLine{{IngredientID: ing1, Quantity: 1}, {IngredientID: ing2, Quantity: 0}}
	if err := RecipeInput(in); err == nil || !strings.Contains(err.Error(), "lines[1].quantity") {
		t.Errorf("error = %v, want it to name lines[1].quantity", err)
	}
}

func TestLocalDateTime(t *testing.T) {
	tests := []struct {
		in      string
		wantErr bool
	}{
		{in: "2026-12-25T18:00"},
		{in: "2028-02-29T00:00"},
		{in: "2026-12-31T23:59"},
		{in: "2026-02-30T10:00", wantErr: true},
		{in: "2026-12-25T24:00", wantErr: true},
		{in: "2026-12-25T12:60", wantErr: true},
		{in: "2026-13-01T12:00", wantErr: true},
		{in: "2026-12-25", wantErr: true},
		{in: "2026-12-25T18:00:00", wantErr: true},
		{in: "2026-12-25 18:00", wantErr: true},
		{in: "2026-12-25T8:00", wantErr: true},
		{in: "2026-12-25T18:00Z", wantErr: true},
		{in: "", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			check(t, LocalDateTime("at", tt.in), tt.wantErr)
		})
	}
}

func TestMealSlot(t *testing.T) {
	for _, s := range model.MealSlots {
		check(t, MealSlot("slot", s), false)
	}
	for _, s := range []model.MealSlot{"", "Dinner", "supper"} {
		check(t, MealSlot("slot", s), true)
	}
}

func TestMealInput(t *testing.T) {
	const (
		att1 = "01936b2e-7f1a-7c3d-8e4f-00000000a001"
		att2 = "01936b2e-7f1a-7c3d-8e4f-00000000a002"
		mt1  = "01936b2e-7f1a-7c3d-8e4f-00000000b001"
		mt2  = "01936b2e-7f1a-7c3d-8e4f-00000000b002"
		rec  = "01936b2e-7f1a-7c3d-8e4f-00000000c001"
	)
	ptr := func(s string) *string { return &s }
	good := func() model.MealInput {
		return model.MealInput{Name: "1 Jan Dinner", Slot: model.MealSlotDinner, RecipeID: ptr(rec),
			Mealtimes: []model.Mealtime{
				{ID: mt1, At: "2027-01-01T18:00", AttendeeIDs: []string{att1, att2}},
				{ID: mt2, At: "2027-01-02T18:00", AttendeeIDs: []string{att1}},
			}}
	}
	mealtimes := func(n int) []model.Mealtime {
		out := make([]model.Mealtime, n)
		for i := range out {
			out[i] = model.Mealtime{ID: fmt.Sprintf("01936b2e-7f1a-7c3d-8e4f-%012x", i+1), At: "2027-01-01T18:00", AttendeeIDs: []string{}}
		}
		return out
	}
	attendees := func(n int) []string {
		out := make([]string, n)
		for i := range out {
			out[i] = fmt.Sprintf("01936b2e-7f1a-7c3d-8e4f-%012x", i+1)
		}
		return out
	}
	tests := []struct {
		name    string
		mutate  func(*model.MealInput)
		wantErr bool
	}{
		{name: "valid", mutate: func(*model.MealInput) {}},
		{name: "at a version", mutate: func(in *model.MealInput) { in.Version = 3 }},
		{name: "null recipe", mutate: func(in *model.MealInput) { in.RecipeID = nil }},
		{name: "bad recipe ID", mutate: func(in *model.MealInput) { in.RecipeID = ptr("pancakes") }, wantErr: true},
		{name: "empty recipe ID", mutate: func(in *model.MealInput) { in.RecipeID = ptr("") }, wantErr: true},
		{name: "100-character name", mutate: func(in *model.MealInput) { in.Name = strings.Repeat("a", 100) }},
		{name: "101-character name", mutate: func(in *model.MealInput) { in.Name = strings.Repeat("a", 101) }, wantErr: true},
		{name: "empty name", mutate: func(in *model.MealInput) { in.Name = "" }},
		{name: "blank name", mutate: func(in *model.MealInput) { in.Name = "   " }, wantErr: true},
		{name: "unknown slot", mutate: func(in *model.MealInput) { in.Slot = "brunch" }, wantErr: true},
		{name: "empty slot", mutate: func(in *model.MealInput) { in.Slot = "" }, wantErr: true},
		{name: "0 mealtimes", mutate: func(in *model.MealInput) { in.Mealtimes = []model.Mealtime{} }, wantErr: true},
		{name: "nil mealtimes", mutate: func(in *model.MealInput) { in.Mealtimes = nil }, wantErr: true},
		{name: "1 mealtime", mutate: func(in *model.MealInput) { in.Mealtimes = mealtimes(1) }},
		{name: "100 mealtimes", mutate: func(in *model.MealInput) { in.Mealtimes = mealtimes(100) }},
		{name: "101 mealtimes", mutate: func(in *model.MealInput) { in.Mealtimes = mealtimes(101) }, wantErr: true},
		{name: "duplicate mealtime ID", mutate: func(in *model.MealInput) { in.Mealtimes[1].ID = mt1 }, wantErr: true},
		{name: "bad mealtime ID", mutate: func(in *model.MealInput) { in.Mealtimes[0].ID = "t1" }, wantErr: true},
		{name: "impossible date", mutate: func(in *model.MealInput) { in.Mealtimes[0].At = "2026-02-30T10:00" }, wantErr: true},
		{name: "hour 24", mutate: func(in *model.MealInput) { in.Mealtimes[1].At = "2027-01-01T24:00" }, wantErr: true},
		{name: "date without time", mutate: func(in *model.MealInput) { in.Mealtimes[0].At = "2027-01-01" }, wantErr: true},
		{name: "time with seconds", mutate: func(in *model.MealInput) { in.Mealtimes[0].At = "2027-01-01T18:00:00" }, wantErr: true},
		{name: "no attendees", mutate: func(in *model.MealInput) { in.Mealtimes[0].AttendeeIDs = []string{} }},
		{name: "nil attendees", mutate: func(in *model.MealInput) { in.Mealtimes[0].AttendeeIDs = nil }},
		{name: "100 attendees", mutate: func(in *model.MealInput) { in.Mealtimes[0].AttendeeIDs = attendees(100) }},
		{name: "101 attendees", mutate: func(in *model.MealInput) { in.Mealtimes[0].AttendeeIDs = attendees(101) }, wantErr: true},
		{name: "duplicate attendee", mutate: func(in *model.MealInput) { in.Mealtimes[0].AttendeeIDs = []string{att1, att1} }, wantErr: true},
		{name: "same attendee in two mealtimes", mutate: func(in *model.MealInput) { in.Mealtimes[1].AttendeeIDs = []string{att1, att2} }},
		{name: "bad attendee ID", mutate: func(in *model.MealInput) { in.Mealtimes[1].AttendeeIDs = []string{"sam"} }, wantErr: true},
		{name: "no cooks", mutate: func(in *model.MealInput) { in.Mealtimes[0].CookIDs = []string{} }},
		{name: "nil cooks", mutate: func(in *model.MealInput) { in.Mealtimes[0].CookIDs = nil }},
		{name: "a cook who isn't eating", mutate: func(in *model.MealInput) {
			in.Mealtimes[0].AttendeeIDs = []string{att1}
			in.Mealtimes[0].CookIDs = []string{att2}
		}},
		{name: "100 cooks", mutate: func(in *model.MealInput) { in.Mealtimes[0].CookIDs = attendees(100) }},
		{name: "101 cooks", mutate: func(in *model.MealInput) { in.Mealtimes[0].CookIDs = attendees(101) }, wantErr: true},
		{name: "duplicate cook", mutate: func(in *model.MealInput) { in.Mealtimes[0].CookIDs = []string{att1, att1} }, wantErr: true},
		{name: "bad cook ID", mutate: func(in *model.MealInput) { in.Mealtimes[1].CookIDs = []string{"sam"} }, wantErr: true},
		{name: "negative version", mutate: func(in *model.MealInput) { in.Version = -1 }, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good()
			tt.mutate(&in)
			check(t, MealInput(in), tt.wantErr)
		})
	}
}

func TestMealInputMessages(t *testing.T) {
	const id = "01936b2e-7f1a-7c3d-8e4f-00000000b001"
	in := model.MealInput{Name: "D", Slot: model.MealSlotDinner, Mealtimes: []model.Mealtime{
		{ID: id, At: "2027-01-01T18:00"}, {ID: id, At: "2027-01-01T18:00"},
	}}
	if err := MealInput(in); err == nil || !strings.Contains(err.Error(), "mealtimes[1]") {
		t.Errorf("error = %v, want it to name mealtimes[1]", err)
	}
	in.Mealtimes = []model.Mealtime{{ID: id, At: "2027-01-01T18:00", AttendeeIDs: []string{id, "x"}}}
	if err := MealInput(in); err == nil || !strings.Contains(err.Error(), "mealtimes[0].attendeeIds[1]") {
		t.Errorf("error = %v, want it to name mealtimes[0].attendeeIds[1]", err)
	}
	in.Mealtimes = []model.Mealtime{{ID: id, At: "2027-01-01T18:00", CookIDs: []string{id, id}}}
	if err := MealInput(in); err == nil || !strings.Contains(err.Error(), "mealtimes[0].cookIds[1]") {
		t.Errorf("error = %v, want it to name mealtimes[0].cookIds[1]", err)
	}
	many := make([]string, 101)
	for i := range many {
		many[i] = fmt.Sprintf("01936b2e-7f1a-7c3d-8e4f-%012x", i+1)
	}
	in.Mealtimes = []model.Mealtime{{ID: id, At: "2027-01-01T18:00", CookIDs: many}}
	if err := MealInput(in); err == nil || !strings.Contains(err.Error(), "mealtimes[0].cookIds") {
		t.Errorf("error = %v, want it to name mealtimes[0].cookIds", err)
	}
}

func TestStockChangeInput(t *testing.T) {
	const ing = "01936b2e-7f1a-7c3d-8e4f-00000000d001"
	const trip = "01936b2e-7f1a-7c3d-8e4f-00000000f001"
	good := func() model.StockChangeInput {
		return model.StockChangeInput{Kind: model.StockChangeAdd, At: "2027-01-01T09:00", IngredientID: ing, Quantity: 2}
	}
	tests := []struct {
		name    string
		mutate  func(*model.StockChangeInput)
		wantErr bool
	}{
		{name: "add", mutate: func(*model.StockChangeInput) {}},
		{name: "remove", mutate: func(in *model.StockChangeInput) { in.Kind = model.StockChangeRemove }},
		{name: "manual change with a tripId", mutate: func(in *model.StockChangeInput) { in.TripID = trip }, wantErr: true},
		{name: "purchase with an at", mutate: func(in *model.StockChangeInput) { in.Kind = model.StockChangePurchase; in.TripID = trip }, wantErr: true},
		{name: "unknown kind", mutate: func(in *model.StockChangeInput) { in.Kind = "spill" }, wantErr: true},
		{name: "empty kind", mutate: func(in *model.StockChangeInput) { in.Kind = "" }, wantErr: true},
		{name: "at a version", mutate: func(in *model.StockChangeInput) { in.Version = 4 }},
		{name: "negative version", mutate: func(in *model.StockChangeInput) { in.Version = -1 }, wantErr: true},
		{name: "date without time", mutate: func(in *model.StockChangeInput) { in.At = "2027-01-01" }, wantErr: true},
		{name: "empty at", mutate: func(in *model.StockChangeInput) { in.At = "" }, wantErr: true},
		{name: "impossible date", mutate: func(in *model.StockChangeInput) { in.At = "2026-02-30T10:00" }, wantErr: true},
		{name: "hour 24", mutate: func(in *model.StockChangeInput) { in.At = "2027-01-01T24:00" }, wantErr: true},
		{name: "bad ingredient ID", mutate: func(in *model.StockChangeInput) { in.IngredientID = "beans" }, wantErr: true},
		{name: "empty ingredient ID", mutate: func(in *model.StockChangeInput) { in.IngredientID = "" }, wantErr: true},
		{name: "fractional quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = 0.25 }},
		{name: "quantity 0", mutate: func(in *model.StockChangeInput) { in.Quantity = 0 }, wantErr: true},
		{name: "negative quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = -1 }, wantErr: true},
		{name: "NaN quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = math.NaN() }, wantErr: true},
		{name: "infinite quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = math.Inf(1) }, wantErr: true},
		{name: "a note", mutate: func(in *model.StockChangeInput) { in.Note = "Brought from home" }},
		{name: "10,000-character note", mutate: func(in *model.StockChangeInput) { in.Note = strings.Repeat("é", 10000) }},
		{name: "10,001-character note", mutate: func(in *model.StockChangeInput) { in.Note = strings.Repeat("a", 10001) }, wantErr: true},
		{name: "invalid UTF-8 note", mutate: func(in *model.StockChangeInput) { in.Note = "a\xffb" }, wantErr: true},
		{name: "blank note", mutate: func(in *model.StockChangeInput) { in.Note = " " }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good()
			tt.mutate(&in)
			check(t, StockChangeInput(in), tt.wantErr)
		})
	}
}

func TestPurchaseInput(t *testing.T) {
	const ing = "01936b2e-7f1a-7c3d-8e4f-00000000d001"
	const trip = "01936b2e-7f1a-7c3d-8e4f-00000000f001"
	good := func() model.StockChangeInput {
		return model.StockChangeInput{Kind: model.StockChangePurchase, TripID: trip, IngredientID: ing, Quantity: 4}
	}
	tests := []struct {
		name    string
		mutate  func(*model.StockChangeInput)
		wantErr bool
	}{
		{name: "purchase", mutate: func(*model.StockChangeInput) {}},
		{name: "at a version", mutate: func(in *model.StockChangeInput) { in.Version = 4 }},
		{name: "negative version", mutate: func(in *model.StockChangeInput) { in.Version = -1 }, wantErr: true},
		{name: "an at", mutate: func(in *model.StockChangeInput) { in.At = "2027-01-01T09:00" }, wantErr: true},
		{name: "a bad at", mutate: func(in *model.StockChangeInput) { in.At = "soon" }, wantErr: true},
		{name: "a note", mutate: func(in *model.StockChangeInput) { in.Note = "on special" }, wantErr: true},
		{name: "a blank note", mutate: func(in *model.StockChangeInput) { in.Note = " " }, wantErr: true},
		{name: "no tripId", mutate: func(in *model.StockChangeInput) { in.TripID = "" }, wantErr: true},
		{name: "bad tripId", mutate: func(in *model.StockChangeInput) { in.TripID = "big-shop" }, wantErr: true},
		{name: "bad ingredient ID", mutate: func(in *model.StockChangeInput) { in.IngredientID = "beans" }, wantErr: true},
		{name: "empty ingredient ID", mutate: func(in *model.StockChangeInput) { in.IngredientID = "" }, wantErr: true},
		{name: "fractional quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = 0.25 }},
		{name: "quantity 0", mutate: func(in *model.StockChangeInput) { in.Quantity = 0 }, wantErr: true},
		{name: "negative quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = -1 }, wantErr: true},
		{name: "NaN quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = math.NaN() }, wantErr: true},
		{name: "infinite quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = math.Inf(1) }, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good()
			tt.mutate(&in)
			check(t, StockChangeInput(in), tt.wantErr)
		})
	}
}

func TestStockChangeInputMessages(t *testing.T) {
	const ing = "01936b2e-7f1a-7c3d-8e4f-00000000d001"
	const trip = "01936b2e-7f1a-7c3d-8e4f-00000000f001"
	manual := model.StockChangeInput{Kind: model.StockChangeAdd, At: "2027-01-01T09:00", IngredientID: ing, Quantity: 1}
	purchase := model.StockChangeInput{Kind: model.StockChangePurchase, TripID: trip, IngredientID: ing, Quantity: 1}
	tests := []struct {
		name string
		in   model.StockChangeInput
		want string
	}{
		{name: "unknown kind", in: model.StockChangeInput{Kind: "spill", At: manual.At, IngredientID: ing, Quantity: 1},
			want: "kind must be add, remove, purchase or notGetting"},
		{name: "manual change with a tripId", in: model.StockChangeInput{Kind: model.StockChangeRemove, TripID: trip, At: manual.At, IngredientID: ing, Quantity: 1},
			want: "tripId is only for purchases"},
		{name: "purchase with an at", in: model.StockChangeInput{Kind: purchase.Kind, TripID: trip, At: manual.At, IngredientID: ing, Quantity: 1},
			want: "a purchase takes its trip's time"},
		{name: "purchase with a note", in: model.StockChangeInput{Kind: purchase.Kind, TripID: trip, Note: "n", IngredientID: ing, Quantity: 1},
			want: "a purchase takes its trip's time"},
		{name: "purchase without a trip", in: model.StockChangeInput{Kind: purchase.Kind, IngredientID: ing, Quantity: 1},
			want: "tripId must be a lowercase UUID"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := StockChangeInput(tt.in); err == nil || err.Error() != tt.want {
				t.Errorf("error = %v, want %q", err, tt.want)
			}
		})
	}
}

func TestTripInput(t *testing.T) {
	good := func() model.TripInput {
		return model.TripInput{Name: "Big shop", At: "2027-01-01T10:00",
			Sections: []model.ShopSection{model.ShopSectionBakery, model.ShopSectionDairy}, Status: model.TripPlanned}
	}
	tests := []struct {
		name    string
		mutate  func(*model.TripInput)
		wantErr bool
	}{
		{name: "planned", mutate: func(*model.TripInput) {}},
		{name: "done", mutate: func(in *model.TripInput) { in.Status = model.TripDone }},
		{name: "unknown status", mutate: func(in *model.TripInput) { in.Status = "cancelled" }, wantErr: true},
		{name: "empty status", mutate: func(in *model.TripInput) { in.Status = "" }, wantErr: true},
		{name: "empty name", mutate: func(in *model.TripInput) { in.Name = "" }, wantErr: true},
		{name: "blank name", mutate: func(in *model.TripInput) { in.Name = "  " }, wantErr: true},
		{name: "1-character name", mutate: func(in *model.TripInput) { in.Name = "B" }},
		{name: "100-character name", mutate: func(in *model.TripInput) { in.Name = strings.Repeat("é", 100) }},
		{name: "101-character name", mutate: func(in *model.TripInput) { in.Name = strings.Repeat("a", 101) }, wantErr: true},
		{name: "invalid UTF-8 name", mutate: func(in *model.TripInput) { in.Name = "a\xffb" }, wantErr: true},
		{name: "date without time", mutate: func(in *model.TripInput) { in.At = "2027-01-01" }, wantErr: true},
		{name: "empty at", mutate: func(in *model.TripInput) { in.At = "" }, wantErr: true},
		{name: "impossible date", mutate: func(in *model.TripInput) { in.At = "2026-02-30T10:00" }, wantErr: true},
		{name: "hour 24", mutate: func(in *model.TripInput) { in.At = "2027-01-01T24:00" }, wantErr: true},
		{name: "no sections", mutate: func(in *model.TripInput) { in.Sections = []model.ShopSection{} }, wantErr: true},
		{name: "nil sections", mutate: func(in *model.TripInput) { in.Sections = nil }, wantErr: true},
		{name: "one section", mutate: func(in *model.TripInput) { in.Sections = []model.ShopSection{model.ShopSectionFrozen} }},
		{name: "every section", mutate: func(in *model.TripInput) { in.Sections = slices.Clone(model.ShopSections) }},
		{name: "every section, reversed", mutate: func(in *model.TripInput) {
			in.Sections = slices.Clone(model.ShopSections)
			slices.Reverse(in.Sections)
		}},
		{name: "unknown section", mutate: func(in *model.TripInput) {
			in.Sections = []model.ShopSection{model.ShopSectionDairy, "deli"}
		}, wantErr: true},
		{name: "repeated section", mutate: func(in *model.TripInput) {
			in.Sections = []model.ShopSection{model.ShopSectionDairy, model.ShopSectionBakery, model.ShopSectionDairy}
		}, wantErr: true},
		{name: "one more than every section", mutate: func(in *model.TripInput) {
			in.Sections = append(slices.Clone(model.ShopSections), model.ShopSectionOther)
		}, wantErr: true},
		{name: "at a version", mutate: func(in *model.TripInput) { in.Version = 4 }},
		{name: "negative version", mutate: func(in *model.TripInput) { in.Version = -1 }, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good()
			tt.mutate(&in)
			check(t, TripInput(in), tt.wantErr)
		})
	}
}

func TestTripInputMessages(t *testing.T) {
	good := model.TripInput{Name: "Big shop", At: "2027-01-01T10:00", Sections: []model.ShopSection{model.ShopSectionDairy}, Status: model.TripPlanned}
	in := good
	in.Status = "cancelled"
	if err := TripInput(in); err == nil || err.Error() != "status must be planned or done" {
		t.Errorf("unknown status: error = %v, want \"status must be planned or done\"", err)
	}
	in = good
	in.Sections = []model.ShopSection{model.ShopSectionDairy, "deli"}
	if err := TripInput(in); err == nil || !strings.Contains(err.Error(), "sections[1]") {
		t.Errorf("unknown section: error = %v, want it to name sections[1]", err)
	}
	in = good
	in.Sections = []model.ShopSection{model.ShopSectionDairy, model.ShopSectionDairy}
	if err := TripInput(in); err == nil || !strings.Contains(err.Error(), "sections[1]") || !strings.Contains(err.Error(), "repeats") {
		t.Errorf("repeated section: error = %v, want it to name sections[1] as a repeat", err)
	}
	in = good
	in.Sections = nil
	if err := TripInput(in); err == nil || err.Error() != fmt.Sprintf("sections must have 1 to %d entries", len(model.ShopSections)) {
		t.Errorf("no sections: error = %v", err)
	}
}

func TestAttendeeInputAwayDates(t *testing.T) {
	with := func(ranges ...model.DateRange) model.AttendeeInput {
		return model.AttendeeInput{Name: "Sam", AwayDates: ranges, Version: 1}
	}
	check(t, AttendeeInput(with()), false)
	check(t, AttendeeInput(with(model.DateRange{From: "2026-12-16", To: "2026-12-16"})), false)
	check(t, AttendeeInput(with(model.DateRange{From: "2026-12-16", To: "2027-01-02"},
		model.DateRange{From: "2026-12-01", To: "2026-12-20"})), false) // overlaps are harmless
	check(t, AttendeeInput(with(model.DateRange{From: "2026-12-17", To: "2026-12-16"})), true)
	check(t, AttendeeInput(with(model.DateRange{From: "2026-02-30", To: "2026-03-01"})), true)
	check(t, AttendeeInput(with(model.DateRange{From: "2026-03-01", To: ""})), true)
	many := make([]model.DateRange, MaxAwayDates+1)
	for i := range many {
		day := fmt.Sprintf("2027-01-%02d", i%28+1)
		many[i] = model.DateRange{From: day, To: fmt.Sprintf("2027-%02d-28", i/28+1)}
	}
	check(t, AttendeeInput(with(many[:MaxAwayDates]...)), false)
	check(t, AttendeeInput(with(many...)), true)
}

func TestAttendeeInputAwayDatesMessages(t *testing.T) {
	err := AttendeeInput(model.AttendeeInput{Name: "Sam", Version: 1,
		AwayDates: []model.DateRange{{From: "2026-12-01", To: "2026-12-02"}, {From: "2026-12-17", To: "2026-12-16"}}})
	if err == nil || err.Error() != "awayDates[1].to must be on or after awayDates[1].from" {
		t.Errorf("error = %v", err)
	}
}

func TestAttendeeInputRepeatedAwayDates(t *testing.T) {
	err := AttendeeInput(model.AttendeeInput{Name: "Sam", Version: 1,
		AwayDates: []model.DateRange{{From: "2026-12-01", To: "2026-12-02"}, {From: "2026-12-03", To: "2026-12-03"}, {From: "2026-12-01", To: "2026-12-02"}}})
	check(t, err, true)
	if err.Error() != "awayDates[2] repeats an earlier range" {
		t.Errorf("error = %v", err)
	}
}

func TestAttendeeInputDietaryNeeds(t *testing.T) {
	with := func(needs ...model.DietaryNeed) model.AttendeeInput {
		return model.AttendeeInput{Name: "Sam", DietaryNeeds: needs, Version: 1}
	}
	check(t, AttendeeInput(with()), false)
	check(t, AttendeeInput(with("vegetarian")), false)
	check(t, AttendeeInput(with("lactose-intolerant", "vegetarian")), false)
	check(t, AttendeeInput(with("vegan")), true)
	check(t, AttendeeInput(with("")), true)
	check(t, AttendeeInput(with("vegetarian", "vegetarian")), true)
}

func TestAttendeeInputDietaryNeedsMessages(t *testing.T) {
	err := AttendeeInput(model.AttendeeInput{Name: "Sam", Version: 1, DietaryNeeds: []model.DietaryNeed{"vegetarian", "vegan"}})
	if err == nil || err.Error() != "dietaryNeeds[1] must be a known dietary need" {
		t.Errorf("unknown: error = %v", err)
	}
	err = AttendeeInput(model.AttendeeInput{Name: "Sam", Version: 1, DietaryNeeds: []model.DietaryNeed{"vegetarian", "vegetarian"}})
	if err == nil || err.Error() != "dietaryNeeds[1] repeats an earlier need" {
		t.Errorf("repeat: error = %v", err)
	}
}

func TestRecipeInputSuitability(t *testing.T) {
	with := func(s map[model.DietaryNeed]model.Suitability) model.RecipeInput {
		return model.RecipeInput{Name: "Lasagne", Servings: 4, Suitability: s, Version: 1}
	}
	check(t, RecipeInput(with(nil)), false)
	check(t, RecipeInput(with(map[model.DietaryNeed]model.Suitability{})), false)
	check(t, RecipeInput(with(map[model.DietaryNeed]model.Suitability{"vegetarian": "suits", "lactose-intolerant": "adaptable"})), false)
	check(t, RecipeInput(with(map[model.DietaryNeed]model.Suitability{"vegetarian": "unsuitable"})), false)
	check(t, RecipeInput(with(map[model.DietaryNeed]model.Suitability{"vegan": "suits"})), true)
	check(t, RecipeInput(with(map[model.DietaryNeed]model.Suitability{"vegetarian": "maybe"})), true)
	check(t, RecipeInput(with(map[model.DietaryNeed]model.Suitability{"vegetarian": ""})), true)
}

func TestRecipeInputSuitabilityMessages(t *testing.T) {
	err := RecipeInput(model.RecipeInput{Name: "L", Servings: 1, Suitability: map[model.DietaryNeed]model.Suitability{"vegan": "suits"}})
	if err == nil || err.Error() != "suitability.vegan must be a known dietary need" {
		t.Errorf("unknown need: error = %v", err)
	}
	err = RecipeInput(model.RecipeInput{Name: "L", Servings: 1, Suitability: map[model.DietaryNeed]model.Suitability{"vegetarian": "maybe"}})
	if err == nil || err.Error() != "suitability.vegetarian must be suits, adaptable or unsuitable" {
		t.Errorf("unknown suitability: error = %v", err)
	}
}

func TestAttendeeInputInitials(t *testing.T) {
	with := func(initials string) model.AttendeeInput {
		return model.AttendeeInput{Name: "Sam", Initials: initials, Version: 1}
	}
	for _, ok := range []string{"J", "jl", "É", "李", "7", "", "  ", " JL "} {
		t.Run(fmt.Sprintf("accepts %q", ok), func(t *testing.T) { check(t, AttendeeInput(with(ok)), false) })
	}
	for _, bad := range []string{"ABC", "J.", "😀", "J L", "\xff"} {
		t.Run(fmt.Sprintf("rejects %q", bad), func(t *testing.T) { check(t, AttendeeInput(with(bad)), true) })
	}
}

func TestAttendeeInputInitialsMessage(t *testing.T) {
	err := AttendeeInput(model.AttendeeInput{Name: "Sam", Initials: "ABC", Version: 1})
	if err == nil || err.Error() != "initials must be 1 or 2 letters or digits" {
		t.Errorf("error = %v", err)
	}
}

func TestRecipeInputTags(t *testing.T) {
	with := func(tags ...string) model.RecipeInput {
		return model.RecipeInput{Name: "Ribs", Servings: 4, Tags: tags, Version: 1}
	}
	check(t, RecipeInput(with()), false)
	check(t, RecipeInput(model.RecipeInput{Name: "Ribs", Servings: 4, Version: 1}), false)
	check(t, RecipeInput(with("BBQ", "quick")), false)
	check(t, RecipeInput(with("a")), false)
	check(t, RecipeInput(with("  "+strings.Repeat("é", 30)+"  ")), false)
	check(t, RecipeInput(with("1", "2", "3", "4", "5", "6", "7", "8", "9", "10")), false)
	check(t, RecipeInput(with("1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11")), true)
	check(t, RecipeInput(with("")), true)
	check(t, RecipeInput(with("   ")), true)
	check(t, RecipeInput(with(strings.Repeat("x", 31))), true)
	check(t, RecipeInput(with(" "+strings.Repeat("x", 31)+" ")), true)
	check(t, RecipeInput(with("BBQ", " bbq ")), true)
	check(t, RecipeInput(with("\xff")), true)
}

func TestRecipeInputTagsMessages(t *testing.T) {
	tests := []struct {
		tags []string
		want string
	}{
		{tags: []string{"1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"}, want: "tags must have at most 10 entries"},
		{tags: []string{"BBQ", " "}, want: "tags[1] is required"},
		{tags: []string{strings.Repeat("x", 31)}, want: "tags[0] must be at most 30 characters"},
		{tags: []string{"BBQ", "quick", " bbq "}, want: "tags[2] repeats an earlier tag, ignoring case"},
	}
	for _, tt := range tests {
		err := RecipeInput(model.RecipeInput{Name: "L", Servings: 1, Tags: tt.tags})
		if err == nil || err.Error() != tt.want {
			t.Errorf("tags %q: error = %v, want %q", tt.tags, err, tt.want)
		}
	}
}

func TestAttendeeInputNote(t *testing.T) {
	with := func(note string) model.AttendeeInput {
		return model.AttendeeInput{Name: "Sam", Note: note, Version: 1}
	}
	padded := "  \n" + strings.Repeat("é", 499) + "\n" + " \t"
	for name, ok := range map[string]string{
		"empty":                           "",
		"blank":                           "   ",
		"line breaks":                     "hates mushrooms\narrives late",
		"500 characters":                  strings.Repeat("é", MaxAttendeeNoteLength),
		"500 with surrounding whitespace": "  " + strings.Repeat("é", MaxAttendeeNoteLength) + "\n ",
		"padded":                          padded,
	} {
		t.Run("accepts "+name, func(t *testing.T) { check(t, AttendeeInput(with(ok)), false) })
	}
	for name, bad := range map[string]string{
		"501 characters":                  strings.Repeat("é", MaxAttendeeNoteLength+1),
		"501 with surrounding whitespace": " " + strings.Repeat("é", MaxAttendeeNoteLength+1) + " ",
		"invalid UTF-8":                   "\xff",
	} {
		t.Run("rejects "+name, func(t *testing.T) { check(t, AttendeeInput(with(bad)), true) })
	}
}

func TestAttendeeInputNoteMessage(t *testing.T) {
	err := AttendeeInput(model.AttendeeInput{Name: "Sam", Note: strings.Repeat("x", 501), Version: 1})
	if err == nil || err.Error() != "note must be at most 500 characters" {
		t.Errorf("error = %v", err)
	}
}

func TestNotGettingInput(t *testing.T) {
	const ing = "01936b2e-7f1a-7c3d-8e4f-00000000d001"
	const trip = "01936b2e-7f1a-7c3d-8e4f-00000000f001"
	good := func() model.StockChangeInput {
		return model.StockChangeInput{Kind: model.StockChangeNotGetting, TripID: trip, IngredientID: ing}
	}
	tests := []struct {
		name    string
		mutate  func(*model.StockChangeInput)
		wantErr bool
	}{
		{name: "not getting", mutate: func(*model.StockChangeInput) {}},
		{name: "at a version", mutate: func(in *model.StockChangeInput) { in.Version = 4 }},
		{name: "negative version", mutate: func(in *model.StockChangeInput) { in.Version = -1 }, wantErr: true},
		{name: "a quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = 1 }, wantErr: true},
		{name: "a negative quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = -1 }, wantErr: true},
		{name: "a NaN quantity", mutate: func(in *model.StockChangeInput) { in.Quantity = math.NaN() }, wantErr: true},
		{name: "an at", mutate: func(in *model.StockChangeInput) { in.At = "2027-01-01T09:00" }, wantErr: true},
		{name: "a note", mutate: func(in *model.StockChangeInput) { in.Note = "out of stock" }, wantErr: true},
		{name: "a blank note", mutate: func(in *model.StockChangeInput) { in.Note = " " }, wantErr: true},
		{name: "no tripId", mutate: func(in *model.StockChangeInput) { in.TripID = "" }, wantErr: true},
		{name: "bad tripId", mutate: func(in *model.StockChangeInput) { in.TripID = "big-shop" }, wantErr: true},
		{name: "bad ingredient ID", mutate: func(in *model.StockChangeInput) { in.IngredientID = "beans" }, wantErr: true},
		{name: "empty ingredient ID", mutate: func(in *model.StockChangeInput) { in.IngredientID = "" }, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := good()
			tt.mutate(&in)
			check(t, StockChangeInput(in), tt.wantErr)
		})
	}
}

func TestNotGettingInputMessages(t *testing.T) {
	const ing = "01936b2e-7f1a-7c3d-8e4f-00000000d001"
	const trip = "01936b2e-7f1a-7c3d-8e4f-00000000f001"
	kind := model.StockChangeNotGetting
	tests := []struct {
		name string
		in   model.StockChangeInput
		want string
	}{
		{name: "with a quantity", in: model.StockChangeInput{Kind: kind, TripID: trip, IngredientID: ing, Quantity: 1},
			want: "not getting takes no quantity"},
		{name: "with an at", in: model.StockChangeInput{Kind: kind, TripID: trip, IngredientID: ing, At: "2027-01-01T09:00"},
			want: "not getting takes its trip's time"},
		{name: "with a note", in: model.StockChangeInput{Kind: kind, TripID: trip, IngredientID: ing, Note: "n"},
			want: "not getting takes its trip's time"},
		{name: "without a trip", in: model.StockChangeInput{Kind: kind, IngredientID: ing},
			want: "tripId must be a lowercase UUID"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := StockChangeInput(tt.in); err == nil || err.Error() != tt.want {
				t.Errorf("error = %v, want %q", err, tt.want)
			}
		})
	}
}
