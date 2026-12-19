package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/aws/aws-lambda-go/events"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"github.com/jarrod-lowe/meal-planner/backend/internal/model"
)

const (
	me       = "11111111-1111-4111-8111-111111111111"
	friend   = "22222222-2222-4222-8222-222222222222"
	stranger = "33333333-3333-4333-8333-333333333333"

	hol        = "01936b2e-7f1a-7c3d-8e4f-000000000001"
	hol2       = "01936b2e-7f1a-7c3d-8e4f-000000000002"
	hol3       = "01936b2e-7f1a-7c3d-8e4f-000000000003"
	missing    = "01936b2e-7f1a-7c3d-8e4f-0000000000ff"
	att        = "01936b2e-7f1a-7c3d-8e4f-0000000000a1"
	newAtt     = "01936b2e-7f1a-7c3d-8e4f-0000000000a2"
	badID      = "not-a-uuid"
	holPK      = model.HolidayPrefix + hol
	meSK       = model.MemberPrefix + me
	friendSK   = model.MemberPrefix + friend
	attSK      = model.AttendeePrefix + att
	meal       = "01936b2e-7f1a-7c3d-8e4f-0000000000c1"
	newMeal    = "01936b2e-7f1a-7c3d-8e4f-0000000000c2"
	recipe     = "01936b2e-7f1a-7c3d-8e4f-0000000000d1"
	mt1        = "01936b2e-7f1a-7c3d-8e4f-0000000000e1"
	mt2        = "01936b2e-7f1a-7c3d-8e4f-0000000000e2"
	mt3        = "01936b2e-7f1a-7c3d-8e4f-0000000000e3"
	mealSK     = model.MealPrefix + meal
	stock      = "01936b2e-7f1a-7c3d-8e4f-0000000000b1"
	newStock   = "01936b2e-7f1a-7c3d-8e4f-0000000000b2"
	ingredient = "01936b2e-7f1a-7c3d-8e4f-0000000000d2"
	stockSK    = model.StockPrefix + stock
	trip       = "01936b2e-7f1a-7c3d-8e4f-0000000000f7"
	newTrip    = "01936b2e-7f1a-7c3d-8e4f-0000000000f8"
	tripSK     = model.TripPrefix + trip
)

const tripResource = "/holidays/{holidayId}/trips/{id}"

// validTrip is a planned trip covering two sections, not in SHOP_SECTIONS
// order.
const validTrip = `{"name":"Corner dairy","at":"2026-12-23T09:00","sections":["dairy","bakery"],"status":"planned","version":0}`

// tripBody returns validTrip with one field replaced by a JSON value, or
// removed when value is empty.
func tripBody(field, value string) string {
	var m map[string]any
	_ = json.Unmarshal([]byte(validTrip), &m)
	if value == "" {
		delete(m, field)
	} else {
		var v any
		_ = json.Unmarshal([]byte(value), &v)
		m[field] = v
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func putTrip(id, body string) request {
	return request{method: "PUT", resource: tripResource, body: body, sub: me, params: mealParams(hol, id)}
}

const validHoliday = `{"name":"Summer","timeZone":"Pacific/Auckland","startDate":"2026-12-20","endDate":"2027-01-05","version":0}`

// validMeal is a meal body with two mealtimes, out of order, and no recipe.
const validMeal = `{"name":"1 Jan Dinner","slot":"dinner","recipeId":null,"mealtimes":[` +
	`{"id":"` + mt2 + `","at":"2027-01-02T18:00","attendeeIds":["` + att + `"]},` +
	`{"id":"` + mt1 + `","at":"2027-01-01T18:00","attendeeIds":[]}],"version":0}`

// mealBody returns validMeal with one field replaced by a JSON value.
func mealBody(field, value string) string {
	var m map[string]any
	_ = json.Unmarshal([]byte(validMeal), &m)
	var v any
	_ = json.Unmarshal([]byte(value), &v)
	m[field] = v
	b, _ := json.Marshal(m)
	return string(b)
}

func mealParams(holidayID, id string) map[string]string {
	return map[string]string{"holidayId": holidayID, "id": id}
}

const stockResource = "/holidays/{holidayId}/stock-changes/{id}"

// validStockChange is an add with a note.
const validStockChange = `{"kind":"add","at":"2026-12-20T09:00","ingredientId":"` + ingredient + `","quantity":3,"note":"Brought from home","version":0}`

// stockBody returns validStockChange with one field replaced by a JSON
// value, or removed when value is empty.
func stockBody(field, value string) string {
	var m map[string]any
	_ = json.Unmarshal([]byte(validStockChange), &m)
	if value == "" {
		delete(m, field)
	} else {
		var v any
		_ = json.Unmarshal([]byte(value), &v)
		m[field] = v
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func putStock(id, body string) request {
	return request{method: "PUT", resource: stockResource, body: body, sub: me, params: mealParams(hol, id)}
}

type request struct {
	method   string
	resource string
	params   map[string]string
	body     string
	sub      string // empty: no claims
}

func (r request) event() events.APIGatewayProxyRequest {
	ev := events.APIGatewayProxyRequest{
		HTTPMethod:     r.method,
		Resource:       r.resource,
		PathParameters: r.params,
		Body:           r.body,
	}
	if r.sub != "" {
		ev.RequestContext.Authorizer = map[string]any{"claims": map[string]any{"sub": r.sub, "name": "Me", "email": "secret@example.com"}}
	}
	return ev
}

type result struct {
	status  int
	body    string
	errCode string
	log     map[string]any
}

func run(t *testing.T, f *fakeStore, r request) result {
	t.Helper()
	var logs bytes.Buffer
	h := newHandler(f, slog.New(slog.NewJSONHandler(&logs, nil)))
	h.now = fixedClock()
	resp, err := h.handle(context.Background(), r.event())
	if err != nil {
		t.Fatalf("handle() error = %v", err)
	}
	res := result{status: resp.StatusCode, body: resp.Body}
	if resp.StatusCode >= 400 {
		var e struct {
			Error struct{ Code, Message string } `json:"error"`
		}
		if err := json.Unmarshal([]byte(resp.Body), &e); err != nil {
			t.Fatalf("error body %q: %v", resp.Body, err)
		}
		if e.Error.Message == "" {
			t.Errorf("error body %s has no message", resp.Body)
		}
		res.errCode = e.Error.Code
	}
	if resp.StatusCode != 204 && resp.Headers["Content-Type"] != "application/json" {
		t.Errorf("Content-Type = %q", resp.Headers["Content-Type"])
	}
	lines := strings.Split(strings.TrimSpace(logs.String()), "\n")
	if len(lines) != 1 {
		t.Fatalf("got %d log lines, want 1:\n%s", len(lines), logs.String())
	}
	if err := json.Unmarshal([]byte(lines[0]), &res.log); err != nil {
		t.Fatalf("log line %q isn't JSON: %v", lines[0], err)
	}
	return res
}

func decode[T any](t *testing.T, body string) T {
	t.Helper()
	var v T
	if err := json.Unmarshal([]byte(body), &v); err != nil {
		t.Fatalf("body %q: %v", body, err)
	}
	return v
}

// seeded returns a store with `hol` (members me and friend, one attendee, one
// meal at version 3, one added stock change at version 2, one trip at
// version 2), `hol2` (me only) and `hol3` (stranger only).
func seeded() *fakeStore {
	f := newFakeStore()
	f.addHoliday(hol, "Summer", "2026-12-20", "2027-01-05", me, friend)
	f.addAttendee(hol, att, "Sam", 2)
	f.addMeal(hol, meal, 3)
	f.addStockChange(hol, stock, model.StockChangeAdd, 2)
	f.addTrip(hol, trip, 2)
	f.addHoliday(hol2, "Autumn", "2026-04-01", "2026-04-05", me)
	f.addHoliday(hol3, "Winter", "2026-07-01", "2026-07-05", stranger)
	return f
}

func holidayParams(id string) map[string]string { return map[string]string{"holidayId": id} }

func TestSuccessPaths(t *testing.T) {
	tests := []struct {
		name       string
		req        request
		seed       func(*fakeStore)
		wantStatus int
		check      func(t *testing.T, f *fakeStore, body string)
	}{
		{
			name:       "list holidays, sorted by start date then name",
			req:        request{method: "GET", resource: "/holidays", sub: me},
			seed:       func(f *fakeStore) { f.addHoliday(missing, "Aardvark", "2026-12-20", "2026-12-21", me) },
			wantStatus: 200,
			check: func(t *testing.T, _ *fakeStore, body string) {
				got := decode[struct{ Holidays []model.Holiday }](t, body)
				var names []string
				for _, h := range got.Holidays {
					names = append(names, h.Name)
				}
				if strings.Join(names, ",") != "Autumn,Aardvark,Summer" {
					t.Errorf("holidays = %v, want Autumn, Aardvark, Summer", names)
				}
			},
		},
		{
			name:       "list holidays when there are none",
			req:        request{method: "GET", resource: "/holidays", sub: "44444444-4444-4444-8444-444444444444"},
			wantStatus: 200,
			check: func(t *testing.T, _ *fakeStore, body string) {
				if body != `{"holidays":[]}` {
					t.Errorf("body = %s, want an empty list", body)
				}
			},
		},
		{
			name:       "create a holiday",
			req:        request{method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(missing), body: validHoliday, sub: stranger},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				h := decode[model.Holiday](t, body)
				if h.ID != missing || h.Name != "Summer" || h.Version != 1 || h.UpdatedBy != stranger || h.TimeZone != "Pacific/Auckland" {
					t.Errorf("holiday = %+v", h)
				}
				if f.calls["IsMember"] != 0 {
					t.Errorf("create checked membership")
				}
				if !f.has(model.HolidayPK(missing), model.MemberPrefix+stranger) {
					t.Errorf("creator isn't a member")
				}
			},
		},
		{
			name: "update a holiday",
			req: request{method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(hol), sub: friend,
				body: `{"name":"Summer 2","timeZone":"Australia/Sydney","startDate":"2026-12-21","endDate":"2027-01-06","version":1}`},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				h := decode[model.Holiday](t, body)
				if h.ID != hol || h.Name != "Summer 2" || h.Version != 2 || h.UpdatedBy != friend || h.TimeZone != "Australia/Sydney" {
					t.Errorf("holiday = %+v", h)
				}
				stored, _ := f.GetHoliday(context.Background(), hol)
				if stored.Name != "Summer 2" || stored.StartDate != "2026-12-21" || stored.EndDate != "2027-01-06" {
					t.Errorf("stored = %+v", stored)
				}
			},
		},
		{
			name:       "get a holiday",
			req:        request{method: "GET", resource: "/holidays/{holidayId}", params: holidayParams(hol), sub: me},
			wantStatus: 200,
			check: func(t *testing.T, _ *fakeStore, body string) {
				for _, want := range []string{`"meals":[{"id":"` + meal + `"`, `"recipeId":null`, `"attendeeIds":[]`, `"trips":[{"id":"` + trip + `","name":"Big shop","at":"2026-12-21T10:00","sections":` + shopSectionsJSON() + `,"status":"planned","version":2`, `"stockChanges":[{"id":"` + stock + `","kind":"add"`, `"note":"Brought from home"`, `"name":"Sam"`, `"userSub":"` + friend + `"`, `"holiday":{"id":"` + hol + `"`} {
					if !strings.Contains(body, want) {
						t.Errorf("body %s lacks %s", body, want)
					}
				}
				if strings.Contains(body, "PK") || strings.Contains(body, "GSI1") {
					t.Errorf("body %s has storage keys", body)
				}
			},
		},
		{
			name:       "delete a holiday",
			req:        request{method: "DELETE", resource: "/holidays/{holidayId}", params: holidayParams(hol), sub: me},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, body string) {
				if f.has(holPK, model.MetaSK) || f.has(holPK, attSK) || f.has(holPK, meSK) {
					t.Errorf("holiday items remain")
				}
				if body != "" {
					t.Errorf("body = %q, want none", body)
				}
			},
		},
		{
			name: "add a member",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/members/{userSub}", sub: me, body: `{"version":0}`,
				params: map[string]string{"holidayId": hol, "userSub": stranger}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				m := decode[model.Member](t, body)
				if m.UserSub != stranger || m.Version != 1 || m.UpdatedBy != me {
					t.Errorf("member = %+v", m)
				}
				var stored model.Member
				if !f.get(model.Key{PK: holPK, SK: model.MemberPrefix + stranger}, &stored) || stored.GSI1PK != model.UserPrefix+stranger || stored.GSI1SK != holPK {
					t.Errorf("stored member = %+v", stored)
				}
			},
		},
		{
			name: "remove another member",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/members/{userSub}", sub: me,
				params: map[string]string{"holidayId": hol, "userSub": friend}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, friendSK) {
					t.Errorf("friend is still a member")
				}
			},
		},
		{
			name: "remove yourself",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/members/{userSub}", sub: me,
				params: map[string]string{"holidayId": hol, "userSub": me}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, meSK) {
					t.Errorf("caller is still a member")
				}
			},
		},
		{
			name: "remove a sub that isn't a member",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/members/{userSub}", sub: me,
				params: map[string]string{"holidayId": hol2, "userSub": stranger}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if !f.has(model.HolidayPK(hol2), meSK) {
					t.Errorf("the only member was removed")
				}
			},
		},
		{
			name: "create an attendee",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"Alex","version":0}`,
				params: map[string]string{"holidayId": hol, "id": newAtt}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				a := decode[model.Attendee](t, body)
				if a.ID != newAtt || a.Name != "Alex" || a.Version != 1 || a.UpdatedBy != me {
					t.Errorf("attendee = %+v", a)
				}
				if !f.has(holPK, model.AttendeePrefix+newAtt) {
					t.Errorf("attendee not stored")
				}
			},
		},
		{
			name: "set an attendee's away dates",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
				body:   `{"name":"Sam","awayDates":[{"from":"2026-12-23","to":"2026-12-24"}],"version":2}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if !strings.Contains(body, `"awayDates":[{"from":"2026-12-23","to":"2026-12-24"}]`) {
					t.Errorf("body = %s", body)
				}
				var stored model.Attendee
				if !f.get(model.Key{PK: holPK, SK: attSK}, &stored) || len(stored.AwayDates) != 1 || stored.AwayDates[0].To != "2026-12-24" {
					t.Errorf("stored = %+v", stored)
				}
			},
		},
		{
			name: "attendee without away dates",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"Alex","version":0}`,
				params: map[string]string{"holidayId": hol, "id": newAtt}},
			wantStatus: 200,
			check: func(t *testing.T, _ *fakeStore, body string) {
				if !strings.Contains(body, `"awayDates":[]`) {
					t.Errorf("body = %s", body)
				}
			},
		},
		{
			name: "set an attendee's dietary needs",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
				body:   `{"name":"Sam","awayDates":[],"dietaryNeeds":["vegetarian","lactose-intolerant"],"version":2}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if !strings.Contains(body, `"dietaryNeeds":["vegetarian","lactose-intolerant"]`) {
					t.Errorf("body = %s", body)
				}
				var stored model.Attendee
				if !f.get(model.Key{PK: holPK, SK: attSK}, &stored) || len(stored.DietaryNeeds) != 2 || stored.DietaryNeeds[1] != model.DietaryNeedLactoseIntolerant {
					t.Errorf("stored = %+v", stored)
				}
			},
		},
		{
			name: "attendee without dietary needs",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"Alex","awayDates":[],"version":0}`,
				params: map[string]string{"holidayId": hol, "id": newAtt}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if !strings.Contains(body, `"dietaryNeeds":[]`) {
					t.Errorf("body = %s", body)
				}
				var stored model.Attendee
				if !f.get(model.Key{PK: holPK, SK: model.AttendeePrefix + newAtt}, &stored) || stored.DietaryNeeds == nil {
					t.Errorf("stored = %+v, want an empty list", stored)
				}
			},
		},
		{
			name: "set an attendee's initials, trimmed",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
				body:   `{"name":"Sam","initials":" sj ","version":2}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if a := decode[model.Attendee](t, body); a.Initials != "sj" {
					t.Errorf("attendee = %+v, want initials sj", a)
				}
				var stored model.Attendee
				if !f.get(model.Key{PK: holPK, SK: attSK}, &stored) || stored.Initials != "sj" {
					t.Errorf("stored = %+v, want initials sj", stored)
				}
			},
		},
		{
			name: "blank initials are automatic",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
				body:   `{"name":"Sam","initials":"  ","version":2}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if strings.Contains(body, "initials") {
					t.Errorf("body = %s, want no initials", body)
				}
				var stored model.Attendee
				if !f.get(model.Key{PK: holPK, SK: attSK}, &stored) || stored.Initials != "" {
					t.Errorf("stored = %+v, want no initials", stored)
				}
			},
		},
		{
			name: "set an attendee's note, trimmed, line breaks kept",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
				body:   `{"name":"Sam","note":"  ` + strings.Repeat("é", 250) + `\n` + strings.Repeat("é", 249) + ` \n ","version":2}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				want := strings.Repeat("é", 250) + "\n" + strings.Repeat("é", 249)
				if a := decode[model.Attendee](t, body); a.Note != want {
					t.Errorf("note = %q, want %q", a.Note, want)
				}
				var stored model.Attendee
				if !f.get(model.Key{PK: holPK, SK: attSK}, &stored) || stored.Note != want {
					t.Errorf("stored note = %q, want %q", stored.Note, want)
				}
			},
		},
		{
			name: "attendee without a note",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"Alex","version":0}`,
				params: map[string]string{"holidayId": hol, "id": newAtt}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if !strings.Contains(body, `"note":""`) {
					t.Errorf("body = %s, want an empty note", body)
				}
				item, ok := f.items[model.Key{PK: holPK, SK: model.AttendeePrefix + newAtt}]
				if !ok {
					t.Fatal("attendee not stored")
				}
				if _, has := item["note"]; has {
					t.Errorf("stored note attribute %v, want none", item["note"])
				}
			},
		},
		{
			name: "a blank note is stored as none",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"Sam","note":" \n ","version":2}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if _, has := f.items[model.Key{PK: holPK, SK: attSK}]["note"]; has {
					t.Errorf("stored a note attribute, want none")
				}
			},
		},
		{
			name: "rename an attendee",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: friend, body: `{"name":"Samantha","version":2}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 200,
			check: func(t *testing.T, _ *fakeStore, body string) {
				a := decode[model.Attendee](t, body)
				if a.Name != "Samantha" || a.Version != 3 || a.UpdatedBy != friend {
					t.Errorf("attendee = %+v", a)
				}
			},
		},
		{
			name: "delete an attendee",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
				params: map[string]string{"holidayId": hol, "kind": "attendees", "id": att}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, attSK) {
					t.Errorf("attendee still stored")
				}
			},
		},
		{
			name: "delete a missing attendee",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
				params: map[string]string{"holidayId": hol, "kind": "attendees", "id": newAtt}},
			wantStatus: 204,
		},
		{
			name:       "create a meal, with its mealtimes sorted by time",
			req:        request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me, body: validMeal, params: mealParams(hol, newMeal)},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				m := decode[model.Meal](t, body)
				if m.ID != newMeal || m.Name != "1 Jan Dinner" || m.Slot != model.MealSlotDinner || m.RecipeID != nil ||
					m.Version != 1 || m.UpdatedBy != me || len(m.Mealtimes) != 2 {
					t.Fatalf("meal = %+v", m)
				}
				if m.Mealtimes[0].ID != mt1 || m.Mealtimes[1].ID != mt2 {
					t.Errorf("mealtimes = %+v, want sorted by at", m.Mealtimes)
				}
				if !strings.Contains(body, `"recipeId":null`) || !strings.Contains(body, `"attendeeIds":[]`) || strings.Contains(body, "PK") {
					t.Errorf("body = %s", body)
				}
				stored, ok := f.meal(hol, newMeal)
				if !ok || stored.Version != 1 || stored.Type != model.TypeMeal || stored.Mealtimes[0].ID != mt1 {
					t.Errorf("stored = %+v (%v)", stored, ok)
				}
			},
		},
		{
			name: "create a nameless meal and read it back",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me,
				body: mealBody("name", `""`), params: mealParams(hol, newMeal)},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if !strings.Contains(body, `"name":""`) {
					t.Errorf("put body = %s, want an empty name", body)
				}
				got := run(t, f, request{method: "GET", resource: "/holidays/{holidayId}", params: holidayParams(hol), sub: me})
				if got.status != 200 || !strings.Contains(got.body, `{"id":"`+newMeal+`","name":""`) {
					t.Errorf("get = %d %s, want the meal with an empty name", got.status, got.body)
				}
			},
		},
		{
			name: "update a meal, sorting equal times by mealtime ID",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: friend, params: mealParams(hol, meal),
				body: `{"name":"Feast","slot":"other","recipeId":"` + recipe + `","mealtimes":[` +
					`{"id":"` + mt3 + `","at":"2027-01-01T12:00","attendeeIds":[]},` +
					`{"id":"` + mt2 + `","at":"2027-01-01T18:00","attendeeIds":[]},` +
					`{"id":"` + mt1 + `","at":"2027-01-01T18:00","attendeeIds":["` + att + `"]}],"version":3}`},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				m := decode[model.Meal](t, body)
				if m.Name != "Feast" || m.Slot != model.MealSlotOther || m.RecipeID == nil || *m.RecipeID != recipe || m.Version != 4 || m.UpdatedBy != friend {
					t.Errorf("meal = %+v", m)
				}
				var ids []string
				for _, mt := range m.Mealtimes {
					ids = append(ids, mt.ID)
				}
				if strings.Join(ids, ",") != mt3+","+mt1+","+mt2 {
					t.Errorf("mealtime order = %v, want mt3, mt1, mt2", ids)
				}
				if stored, _ := f.meal(hol, meal); stored.Version != 4 || stored.Name != "Feast" {
					t.Errorf("stored = %+v", stored)
				}
			},
		},
		{
			name:       "delete a meal",
			req:        request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me, params: map[string]string{"holidayId": hol, "kind": "meals", "id": meal}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, mealSK) || !f.has(holPK, attSK) {
					t.Errorf("wrong item deleted")
				}
			},
		},
		{
			name:       "delete a meal by its own resource",
			req:        request{method: "DELETE", resource: "/holidays/{holidayId}/meals/{id}", sub: me, params: mealParams(hol, meal)},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, mealSK) || !f.has(holPK, attSK) {
					t.Errorf("wrong item deleted")
				}
			},
		},
		{
			name:       "delete a missing meal",
			req:        request{method: "DELETE", resource: "/holidays/{holidayId}/meals/{id}", sub: me, params: mealParams(hol, newMeal)},
			wantStatus: 204,
		},
		{
			name: "delete an attendee by its own resource",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, attSK) {
					t.Errorf("attendee still stored")
				}
			},
		},
		{
			name:       "create an added stock change",
			req:        putStock(newStock, validStockChange),
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				s := decode[model.StockChange](t, body)
				want := model.StockChange{ID: newStock, Kind: model.StockChangeAdd, At: "2026-12-20T09:00", IngredientID: ingredient,
					Quantity: 3, Note: "Brought from home", Versioned: model.Versioned{Version: 1, UpdatedAt: fakeNow, UpdatedBy: me}}
				if s != want {
					t.Errorf("stock change = %+v, want %+v", s, want)
				}
				if strings.Contains(body, "PK") {
					t.Errorf("body %s has storage keys", body)
				}
				stored, _, ok := f.stockChange(hol, newStock)
				if !ok || stored.Type != model.TypeStockChange || stored.Version != 1 || stored.Note != "Brought from home" {
					t.Errorf("stored = %+v (%v)", stored, ok)
				}
			},
		},
		{
			name:       "create a removed stock change without a note",
			req:        putStock(newStock, strings.Replace(stockBody("note", ""), `"kind":"add"`, `"kind":"remove"`, 1)),
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				s := decode[model.StockChange](t, body)
				if s.Kind != model.StockChangeRemove || s.Version != 1 || strings.Contains(body, "note") {
					t.Errorf("stock change = %s", body)
				}
				if _, av, ok := f.stockChange(hol, newStock); !ok || av["note"] != nil {
					t.Errorf("stored = %v (%v), want no note", av, ok)
				}
			},
		},
		{
			name:       "an empty note is stored as no note",
			req:        putStock(newStock, stockBody("note", `""`)),
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				if strings.Contains(body, "note") {
					t.Errorf("body = %s, want no note", body)
				}
				if _, av, ok := f.stockChange(hol, newStock); !ok || av["note"] != nil {
					t.Errorf("stored = %v (%v), want no note", av, ok)
				}
			},
		},
		{
			name: "update a stock change, keeping its kind",
			req: request{method: "PUT", resource: stockResource, sub: friend, params: mealParams(hol, stock),
				body: `{"kind":"add","at":"2026-12-21T10:30","ingredientId":"` + ingredient + `","quantity":0.5,"version":2}`},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				s := decode[model.StockChange](t, body)
				if s.At != "2026-12-21T10:30" || s.Quantity != 0.5 || s.Note != "" || s.Version != 3 || s.UpdatedBy != friend {
					t.Errorf("stock change = %+v", s)
				}
				if stored, av, _ := f.stockChange(hol, stock); stored.Version != 3 || stored.Quantity != 0.5 || av["note"] != nil {
					t.Errorf("stored = %+v", stored)
				}
			},
		},
		{
			name: "delete a stock change",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
				params: map[string]string{"holidayId": hol, "kind": "stock-changes", "id": stock}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, stockSK) || !f.has(holPK, mealSK) {
					t.Errorf("wrong item deleted")
				}
			},
		},
		{
			name:       "delete a stock change by its own resource",
			req:        request{method: "DELETE", resource: stockResource, sub: me, params: mealParams(hol, stock)},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, stockSK) || !f.has(holPK, mealSK) {
					t.Errorf("wrong item deleted")
				}
			},
		},
		{
			name:       "delete a missing stock change",
			req:        request{method: "DELETE", resource: stockResource, sub: me, params: mealParams(hol, newStock)},
			wantStatus: 204,
		},
		{
			name:       "create a trip, keeping its sections in order",
			req:        putTrip(newTrip, validTrip),
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				s := decode[model.ShoppingTrip](t, body)
				want := model.ShoppingTrip{ID: newTrip, Name: "Corner dairy", At: "2026-12-23T09:00",
					Sections: []model.ShopSection{model.ShopSectionDairy, model.ShopSectionBakery}, Status: model.TripPlanned,
					Versioned: model.Versioned{Version: 1, UpdatedAt: fakeNow, UpdatedBy: me}}
				if !reflect.DeepEqual(s, want) {
					t.Errorf("trip = %+v, want %+v", s, want)
				}
				if strings.Contains(body, "PK") {
					t.Errorf("body %s has storage keys", body)
				}
				stored, ok := f.trip(hol, newTrip)
				if !ok || stored.Type != model.TypeTrip || stored.Version != 1 ||
					!reflect.DeepEqual(stored.Sections, want.Sections) || stored.Status != model.TripPlanned {
					t.Errorf("stored = %+v (%v)", stored, ok)
				}
			},
		},
		{
			name: "update a trip",
			req: request{method: "PUT", resource: tripResource, sub: friend, params: mealParams(hol, trip),
				body: `{"name":"Big shop 2","at":"2026-12-22T11:30","sections":["frozen"],"status":"planned","version":2}`},
			wantStatus: 200,
			check: func(t *testing.T, f *fakeStore, body string) {
				s := decode[model.ShoppingTrip](t, body)
				if s.Name != "Big shop 2" || s.At != "2026-12-22T11:30" || s.Version != 3 || s.UpdatedBy != friend ||
					!reflect.DeepEqual(s.Sections, []model.ShopSection{model.ShopSectionFrozen}) {
					t.Errorf("trip = %+v", s)
				}
				if stored, _ := f.trip(hol, trip); stored.Version != 3 || stored.Name != "Big shop 2" || len(stored.Sections) != 1 {
					t.Errorf("stored = %+v", stored)
				}
			},
		},
		{
			name: "delete a trip",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
				params: map[string]string{"holidayId": hol, "kind": "trips", "id": trip}},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, tripSK) || !f.has(holPK, stockSK) || !f.has(holPK, mealSK) {
					t.Errorf("wrong item deleted")
				}
			},
		},
		{
			name:       "delete a trip by its own resource",
			req:        request{method: "DELETE", resource: tripResource, sub: me, params: mealParams(hol, trip)},
			wantStatus: 204,
			check: func(t *testing.T, f *fakeStore, _ string) {
				if f.has(holPK, tripSK) || !f.has(holPK, stockSK) || !f.has(holPK, mealSK) {
					t.Errorf("wrong item deleted")
				}
			},
		},
		{
			name:       "delete a missing trip",
			req:        request{method: "DELETE", resource: tripResource, sub: me, params: mealParams(hol, newTrip)},
			wantStatus: 204,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := seeded()
			if tt.seed != nil {
				tt.seed(f)
			}
			res := run(t, f, tt.req)
			if res.status != tt.wantStatus {
				t.Fatalf("status = %d, want %d (body %s)", res.status, tt.wantStatus, res.body)
			}
			if tt.check != nil {
				tt.check(t, f, res.body)
			}
		})
	}
}

// Every route under /holidays/{holidayId}, except creating a holiday.
func memberRoutes(holidayID string) map[string]request {
	return map[string]request{
		"update holiday": {method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(holidayID),
			body: strings.Replace(validHoliday, `"version":0`, `"version":1`, 1)},
		"get holiday":    {method: "GET", resource: "/holidays/{holidayId}", params: holidayParams(holidayID)},
		"delete holiday": {method: "DELETE", resource: "/holidays/{holidayId}", params: holidayParams(holidayID)},
		"add member": {method: "PUT", resource: "/holidays/{holidayId}/members/{userSub}", body: `{"version":0}`,
			params: map[string]string{"holidayId": holidayID, "userSub": friend}},
		"remove member": {method: "DELETE", resource: "/holidays/{holidayId}/members/{userSub}",
			params: map[string]string{"holidayId": holidayID, "userSub": friend}},
		"put attendee": {method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", body: `{"name":"A","version":0}`,
			params: map[string]string{"holidayId": holidayID, "id": newAtt}},
		"delete attendee": {method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}",
			params: map[string]string{"holidayId": holidayID, "kind": "attendees", "id": att}},
		"put meal":    {method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", body: validMeal, params: mealParams(holidayID, newMeal)},
		"delete meal": {method: "DELETE", resource: "/holidays/{holidayId}/meals/{id}", params: mealParams(holidayID, meal)},
		"delete meal by kind": {method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}",
			params: map[string]string{"holidayId": holidayID, "kind": "meals", "id": meal}},
		"put stock change":    {method: "PUT", resource: stockResource, body: validStockChange, params: mealParams(holidayID, newStock)},
		"delete stock change": {method: "DELETE", resource: stockResource, params: mealParams(holidayID, stock)},
		"delete stock change by kind": {method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}",
			params: map[string]string{"holidayId": holidayID, "kind": "stock-changes", "id": stock}},
		"put trip":    {method: "PUT", resource: tripResource, body: validTrip, params: mealParams(holidayID, newTrip)},
		"delete trip": {method: "DELETE", resource: tripResource, params: mealParams(holidayID, trip)},
		"delete trip by kind": {method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}",
			params: map[string]string{"holidayId": holidayID, "kind": "trips", "id": trip}},
	}
}

func TestMembership(t *testing.T) {
	cases := []struct {
		name       string
		holidayID  string
		wantStatus int
		wantCode   string
	}{
		{name: "not a member", holidayID: hol3, wantStatus: 403, wantCode: "not-a-member"},
		{name: "missing holiday", holidayID: missing, wantStatus: 404, wantCode: "not-found"},
	}
	for _, c := range cases {
		for route, req := range memberRoutes(c.holidayID) {
			t.Run(c.name+"/"+route, func(t *testing.T) {
				f := seeded()
				req.sub = me
				res := run(t, f, req)
				if res.status != c.wantStatus || res.errCode != c.wantCode {
					t.Errorf("got %d %s, want %d %s", res.status, res.errCode, c.wantStatus, c.wantCode)
				}
				if f.calls["Put"]+f.calls["Delete"]+f.calls["DeleteHoliday"]+f.calls["CreateHoliday"] != 0 {
					t.Errorf("wrote to the store: %v", f.calls)
				}
				if c.holidayID == hol3 && !f.has(model.HolidayPK(hol3), model.MetaSK) {
					t.Errorf("holiday was changed")
				}
			})
		}
	}
}

func TestConflicts(t *testing.T) {
	tests := []struct {
		name        string
		req         request
		seed        func(*fakeStore)
		wantCode    string
		wantCurrent string // a substring of the `current` JSON, or "null"
	}{
		{
			name:     "create an existing holiday",
			req:      request{method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(hol3), body: validHoliday, sub: me},
			wantCode: "already-exists",
		},
		{
			name: "update a holiday at a stale version",
			req: request{method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(hol), sub: me,
				body: strings.Replace(validHoliday, `"version":0`, `"version":7`, 1)},
			wantCode:    "version-conflict",
			wantCurrent: `"name":"Summer"`,
		},
		{
			name: "add an existing member",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/members/{userSub}", sub: me, body: `{"version":0}`,
				params: map[string]string{"holidayId": hol, "userSub": friend}},
			wantCode: "already-exists",
		},
		{
			name: "create an existing attendee",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"A","version":0}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantCode: "already-exists",
		},
		{
			name: "rename an attendee at a stale version",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"A","version":1}`,
				params: map[string]string{"holidayId": hol, "id": att}},
			wantCode:    "version-conflict",
			wantCurrent: `"version":2`,
		},
		{
			name: "rename a deleted attendee",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me, body: `{"name":"A","version":1}`,
				params: map[string]string{"holidayId": hol, "id": newAtt}},
			wantCode:    "version-conflict",
			wantCurrent: "null",
		},
		{
			name:     "create an existing meal",
			req:      request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me, body: validMeal, params: mealParams(hol, meal)},
			wantCode: "already-exists",
		},
		{
			name: "update a meal at a stale version",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me, body: mealBody("version", "2"),
				params: mealParams(hol, meal)},
			wantCode:    "version-conflict",
			wantCurrent: `"version":3`,
		},
		{
			name: "update a deleted meal",
			req: request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me, body: mealBody("version", "1"),
				params: mealParams(hol, newMeal)},
			wantCode:    "version-conflict",
			wantCurrent: "null",
		},
		{
			name:     "create an existing stock change",
			req:      putStock(stock, validStockChange),
			wantCode: "already-exists",
		},
		{
			name:        "update a stock change at a stale version",
			req:         putStock(stock, stockBody("version", "1")),
			wantCode:    "version-conflict",
			wantCurrent: `"version":2`,
		},
		{
			name:        "change a stock change's kind at a stale version",
			req:         putStock(stock, strings.Replace(stockBody("version", "1"), `"kind":"add"`, `"kind":"remove"`, 1)),
			wantCode:    "version-conflict",
			wantCurrent: `"kind":"add"`,
		},
		{
			name:        "update a deleted stock change",
			req:         putStock(newStock, stockBody("version", "1")),
			wantCode:    "version-conflict",
			wantCurrent: "null",
		},
		{
			name:     "create an existing trip",
			req:      putTrip(trip, validTrip),
			wantCode: "already-exists",
		},
		{
			name:        "update a trip at a stale version",
			req:         putTrip(trip, tripBody("version", "1")),
			wantCode:    "version-conflict",
			wantCurrent: `"name":"Big shop"`,
		},
		{
			name:        "update a deleted trip",
			req:         putTrip(newTrip, tripBody("version", "1")),
			wantCode:    "version-conflict",
			wantCurrent: "null",
		},
		{
			name: "remove the last member (yourself)",
			req: request{method: "DELETE", resource: "/holidays/{holidayId}/members/{userSub}", sub: me,
				params: map[string]string{"holidayId": hol2, "userSub": me}},
			wantCode: "last-member",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := seeded()
			res := run(t, f, tt.req)
			if res.status != 409 || res.errCode != tt.wantCode {
				t.Fatalf("got %d %s, want 409 %s (body %s)", res.status, res.errCode, tt.wantCode, res.body)
			}
			body := decode[map[string]json.RawMessage](t, res.body)
			current, ok := body["current"]
			switch {
			case tt.wantCurrent == "" && ok:
				t.Errorf("body %s has current", res.body)
			case tt.wantCurrent == "null" && string(current) != "null":
				t.Errorf("current = %s, want null", current)
			case tt.wantCurrent != "" && !strings.Contains(string(current), tt.wantCurrent):
				t.Errorf("current = %s, want it to contain %s", current, tt.wantCurrent)
			}
			if strings.Contains(string(current), "PK") {
				t.Errorf("current %s has storage keys", current)
			}
		})
	}
	t.Run("last member stays", func(t *testing.T) {
		f := seeded()
		run(t, f, request{method: "DELETE", resource: "/holidays/{holidayId}/members/{userSub}", sub: me,
			params: map[string]string{"holidayId": hol2, "userSub": me}})
		if !f.has(model.HolidayPK(hol2), meSK) {
			t.Errorf("the last member was removed")
		}
	})
}

func TestValidation(t *testing.T) {
	holidayBody := func(field, value string) string {
		var m map[string]any
		_ = json.Unmarshal([]byte(validHoliday), &m)
		var v any
		_ = json.Unmarshal([]byte(value), &v)
		m[field] = v
		b, _ := json.Marshal(m)
		return string(b)
	}
	putHoliday := func(body string) request {
		return request{method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(missing), body: body, sub: me}
	}
	putAttendee := func(id, body string) request {
		return request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", body: body, sub: me,
			params: map[string]string{"holidayId": hol, "id": id}}
	}
	putMeal := func(id, body string) request {
		return request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", body: body, sub: me, params: mealParams(hol, id)}
	}
	tests := []struct {
		name string
		req  request
	}{
		{name: "holiday: bad id", req: request{method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(badID), body: validHoliday, sub: me}},
		{name: "holiday: not JSON", req: putHoliday(`{`)},
		{name: "holiday: empty name", req: putHoliday(holidayBody("name", `""`))},
		{name: "holiday: whitespace name", req: putHoliday(holidayBody("name", `"   "`))},
		{name: "holiday: long name", req: putHoliday(holidayBody("name", `"`+strings.Repeat("x", 101)+`"`))},
		{name: "holiday: bad time zone", req: putHoliday(holidayBody("timeZone", `"Mars/Olympus"`))},
		{name: "holiday: bad start date", req: putHoliday(holidayBody("startDate", `"2026-02-30"`))},
		{name: "holiday: bad end date", req: putHoliday(holidayBody("endDate", `"2026/12/01"`))},
		{name: "holiday: end before start", req: putHoliday(holidayBody("endDate", `"2026-12-19"`))},
		{name: "holiday: negative version", req: putHoliday(holidayBody("version", `-1`))},
		{name: "get holiday: bad id", req: request{method: "GET", resource: "/holidays/{holidayId}", params: holidayParams(badID), sub: me}},
		{name: "delete holiday: bad id", req: request{method: "DELETE", resource: "/holidays/{holidayId}", params: holidayParams(badID), sub: me}},
		{name: "member: bad sub", req: request{method: "PUT", resource: "/holidays/{holidayId}/members/{userSub}", body: `{"version":0}`, sub: me,
			params: map[string]string{"holidayId": hol, "userSub": "nope"}}},
		{name: "member: version not 0", req: request{method: "PUT", resource: "/holidays/{holidayId}/members/{userSub}", body: `{"version":1}`, sub: me,
			params: map[string]string{"holidayId": hol, "userSub": stranger}}},
		{name: "member: not JSON", req: request{method: "PUT", resource: "/holidays/{holidayId}/members/{userSub}", body: `x`, sub: me,
			params: map[string]string{"holidayId": hol, "userSub": stranger}}},
		{name: "remove member: bad sub", req: request{method: "DELETE", resource: "/holidays/{holidayId}/members/{userSub}", sub: me,
			params: map[string]string{"holidayId": hol, "userSub": "nope"}}},
		{name: "attendee: bad id", req: putAttendee(badID, `{"name":"A","version":0}`)},
		{name: "attendee: bad holiday id", req: request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", body: `{"name":"A","version":0}`, sub: me,
			params: map[string]string{"holidayId": badID, "id": newAtt}}},
		{name: "attendee: empty name", req: putAttendee(newAtt, `{"name":"","version":0}`)},
		{name: "attendee: long name", req: putAttendee(newAtt, `{"name":"`+strings.Repeat("é", 101)+`","version":0}`)},
		{name: "attendee: negative version", req: putAttendee(newAtt, `{"name":"A","version":-2}`)},
		{name: "attendee: not JSON", req: putAttendee(newAtt, `[]`)},
		{name: "attendee: away to before from", req: putAttendee(newAtt, `{"name":"A","awayDates":[{"from":"2026-12-24","to":"2026-12-23"}],"version":0}`)},
		{name: "attendee: repeated away dates", req: putAttendee(newAtt, `{"name":"A","awayDates":[{"from":"2026-12-23","to":"2026-12-24"},{"from":"2026-12-23","to":"2026-12-24"}],"version":0}`)},
		{name: "attendee: away date not real", req: putAttendee(newAtt, `{"name":"A","awayDates":[{"from":"2026-02-30","to":"2026-03-01"}],"version":0}`)},
		{name: "attendee: unknown dietary need", req: putAttendee(newAtt, `{"name":"A","dietaryNeeds":["vegan"],"version":0}`)},
		{name: "attendee: repeated dietary need", req: putAttendee(newAtt, `{"name":"A","dietaryNeeds":["vegetarian","vegetarian"],"version":0}`)},
		{name: "attendee: three initials", req: putAttendee(newAtt, `{"name":"A","initials":"ABC","version":0}`)},
		{name: "attendee: punctuation in initials", req: putAttendee(newAtt, `{"name":"A","initials":"J.","version":0}`)},
		{name: "attendee: long note", req: putAttendee(newAtt, `{"name":"A","note":" `+strings.Repeat("é", 501)+` ","version":0}`)},
		{name: "delete: unsupported kind", req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
			params: map[string]string{"holidayId": hol, "kind": "recipes", "id": att}}},
		{name: "delete: unknown kind", req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
			params: map[string]string{"holidayId": hol, "kind": "members", "id": att}}},
		{name: "delete: bad id", req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
			params: map[string]string{"holidayId": hol, "kind": "attendees", "id": badID}}},
		{name: "delete meal: bad id", req: request{method: "DELETE", resource: "/holidays/{holidayId}/meals/{id}", sub: me, params: mealParams(hol, badID)}},
		{name: "meal: bad id", req: putMeal(badID, validMeal)},
		{name: "meal: bad holiday id", req: request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", body: validMeal, sub: me, params: mealParams(badID, newMeal)}},
		{name: "meal: not JSON", req: putMeal(newMeal, `{"name":`)},
		{name: "meal: whitespace name", req: putMeal(newMeal, mealBody("name", `"   "`))},
		{name: "meal: long name", req: putMeal(newMeal, mealBody("name", `"`+strings.Repeat("x", 101)+`"`))},
		{name: "meal: unknown slot", req: putMeal(newMeal, mealBody("slot", `"brunch"`))},
		{name: "meal: bad recipe id", req: putMeal(newMeal, mealBody("recipeId", `"pancakes"`))},
		{name: "meal: no mealtimes", req: putMeal(newMeal, mealBody("mealtimes", `[]`))},
		{name: "meal: duplicate mealtime ids", req: putMeal(newMeal, mealBody("mealtimes",
			`[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":[]},{"id":"`+mt1+`","at":"2027-01-02T18:00","attendeeIds":[]}]`))},
		{name: "meal: impossible time", req: putMeal(newMeal, mealBody("mealtimes", `[{"id":"`+mt1+`","at":"2026-02-30T10:00","attendeeIds":[]}]`))},
		{name: "meal: hour 24", req: putMeal(newMeal, mealBody("mealtimes", `[{"id":"`+mt1+`","at":"2027-01-01T24:00","attendeeIds":[]}]`))},
		{name: "meal: duplicate attendee", req: putMeal(newMeal, mealBody("mealtimes",
			`[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":["`+att+`","`+att+`"]}]`))},
		{name: "meal: bad attendee id", req: putMeal(newMeal, mealBody("mealtimes", `[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":["sam"]}]`))},
		{name: "meal: duplicate cook", req: putMeal(newMeal, mealBody("mealtimes",
			`[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":[],"cookIds":["`+att+`","`+att+`"]}]`))},
		{name: "meal: bad cook id", req: putMeal(newMeal, mealBody("mealtimes", `[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":[],"cookIds":["sam"]}]`))},
		{name: "meal: 101 cooks", req: putMeal(newMeal, mealBody("mealtimes", `[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":[],"cookIds":`+cookList(101)+`}]`))},
		{name: "meal: non-boolean help yourself", req: putMeal(newMeal, mealBody("mealtimes", `[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":[],"cookIds":[],"helpYourself":"yes"}]`))},
		{name: "meal: negative version", req: putMeal(newMeal, mealBody("version", `-1`))},
		{name: "stock change: bad id", req: putStock(badID, validStockChange)},
		{name: "stock change: bad holiday id", req: request{method: "PUT", resource: stockResource, body: validStockChange, sub: me, params: mealParams(badID, newStock)}},
		{name: "stock change: not JSON", req: putStock(newStock, `{"kind":`)},
		{name: "stock change: purchase with an at", req: putStock(newStock, stockBody("kind", `"purchase"`))},
		{name: "stock change: manual with a tripId", req: putStock(newStock, stockBody("tripId", `"`+trip+`"`))},
		{name: "purchase: no tripId", req: putStock(newStock, `{"kind":"purchase","ingredientId":"`+ingredient+`","quantity":4,"version":0}`)},
		{name: "purchase: bad tripId", req: putStock(newStock, purchaseBody("big-shop", 0))},
		{name: "purchase: quantity 0", req: putStock(newStock, strings.Replace(purchaseBody(trip, 0), `"quantity":4`, `"quantity":0`, 1))},
		{name: "not getting: no tripId", req: putStock(newStock, `{"kind":"notGetting","ingredientId":"`+ingredient+`","version":0}`)},
		{name: "not getting: no ingredientId", req: putStock(newStock, `{"kind":"notGetting","tripId":"`+trip+`","version":0}`)},
		{name: "not getting: a quantity", req: putStock(newStock, strings.Replace(notGettingBody(trip, 0), `"version"`, `"quantity":1,"version"`, 1))},
		{name: "not getting: an at", req: putStock(newStock, strings.Replace(notGettingBody(trip, 0), `"version"`, `"at":"2026-12-21T10:00","version"`, 1))},
		{name: "not getting: a note", req: putStock(newStock, strings.Replace(notGettingBody(trip, 0), `"version"`, `"note":"none left","version"`, 1))},
		{name: "trip: unknown status", req: putTrip(newTrip, tripBody("status", `"cancelled"`))},
		{name: "stock change: unknown kind", req: putStock(newStock, stockBody("kind", `"spill"`))},
		{name: "stock change: no kind", req: putStock(newStock, stockBody("kind", ""))},
		{name: "stock change: date without time", req: putStock(newStock, stockBody("at", `"2026-12-20"`))},
		{name: "stock change: impossible time", req: putStock(newStock, stockBody("at", `"2026-02-30T10:00"`))},
		{name: "stock change: bad ingredient id", req: putStock(newStock, stockBody("ingredientId", `"beans"`))},
		{name: "stock change: quantity 0", req: putStock(newStock, stockBody("quantity", `0`))},
		{name: "stock change: negative quantity", req: putStock(newStock, stockBody("quantity", `-1`))},
		{name: "stock change: long note", req: putStock(newStock, stockBody("note", `"`+strings.Repeat("x", 10001)+`"`))},
		{name: "stock change: negative version", req: putStock(newStock, stockBody("version", `-1`))},
		{name: "delete stock change: bad id", req: request{method: "DELETE", resource: stockResource, sub: me, params: mealParams(hol, badID)}},
		{name: "trip: bad id", req: putTrip(badID, validTrip)},
		{name: "trip: bad holiday id", req: request{method: "PUT", resource: tripResource, body: validTrip, sub: me, params: mealParams(badID, newTrip)}},
		{name: "trip: not JSON", req: putTrip(newTrip, `{"name":`)},
		{name: "trip: unknown status", req: putTrip(newTrip, tripBody("status", `"cancelled"`))},
		{name: "trip: no status", req: putTrip(newTrip, tripBody("status", ""))},
		{name: "trip: no name", req: putTrip(newTrip, tripBody("name", ""))},
		{name: "trip: long name", req: putTrip(newTrip, tripBody("name", `"`+strings.Repeat("x", 101)+`"`))},
		{name: "trip: date without time", req: putTrip(newTrip, tripBody("at", `"2026-12-23"`))},
		{name: "trip: impossible time", req: putTrip(newTrip, tripBody("at", `"2026-02-30T10:00"`))},
		{name: "trip: no sections", req: putTrip(newTrip, tripBody("sections", `[]`))},
		{name: "trip: sections missing", req: putTrip(newTrip, tripBody("sections", ""))},
		{name: "trip: unknown section", req: putTrip(newTrip, tripBody("sections", `["dairy","deli"]`))},
		{name: "trip: repeated section", req: putTrip(newTrip, tripBody("sections", `["dairy","bakery","dairy"]`))},
		{name: "trip: negative version", req: putTrip(newTrip, tripBody("version", `-1`))},
		{name: "delete trip: bad id", req: request{method: "DELETE", resource: tripResource, sub: me, params: mealParams(hol, badID)}},
		{name: "delete: purchases kind", req: request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
			params: map[string]string{"holidayId": hol, "kind": "purchases", "id": trip}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := seeded()
			res := run(t, f, tt.req)
			if res.status != 400 || res.errCode != "validation" {
				t.Errorf("got %d %s, want 400 validation (body %s)", res.status, res.errCode, res.body)
			}
			if f.calls["Put"]+f.calls["Delete"]+f.calls["CreateHoliday"]+f.calls["DeleteHoliday"] != 0 {
				t.Errorf("wrote to the store: %v", f.calls)
			}
		})
	}
}

func errorMessage(t *testing.T, body string) string {
	t.Helper()
	return decode[struct {
		Error struct{ Message string } `json:"error"`
	}](t, body).Error.Message
}

func TestStockChangeKindIsFixed(t *testing.T) {
	f := seeded()
	res := run(t, f, putStock(stock, strings.Replace(stockBody("version", "2"), `"kind":"add"`, `"kind":"remove"`, 1)))
	if res.status != 400 || res.errCode != "validation" {
		t.Fatalf("got %d %s, want 400 validation (body %s)", res.status, res.errCode, res.body)
	}
	if msg := errorMessage(t, res.body); msg != "a stock change's kind can't be changed" {
		t.Errorf("message = %q", msg)
	}
	if stored, _, _ := f.stockChange(hol, stock); stored.Kind != model.StockChangeAdd || stored.Version != 2 || stored.Quantity != 2 {
		t.Errorf("stored = %+v, want it unchanged", stored)
	}
}

func TestStockChangeValidationMessages(t *testing.T) {
	res := run(t, seeded(), putStock(newStock, stockBody("kind", `"purchase"`)))
	if msg := errorMessage(t, res.body); msg != "a purchase takes its trip's time" {
		t.Errorf("purchase with an at: message = %q", msg)
	}
	res = run(t, seeded(), putStock(newStock, stockBody("tripId", `"`+trip+`"`)))
	if msg := errorMessage(t, res.body); msg != "tripId is only for purchases" {
		t.Errorf("manual change with a tripId: message = %q", msg)
	}
	res = run(t, seeded(), request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
		params: map[string]string{"holidayId": hol, "kind": "purchases", "id": stock}})
	if msg := errorMessage(t, res.body); !strings.Contains(msg, "stock-changes") {
		t.Errorf("unsupported delete kind: message = %q, want it to name stock-changes", msg)
	}
}

func TestTripValidationMessages(t *testing.T) {
	f := seeded()
	res := run(t, f, putTrip(newTrip, tripBody("status", `"cancelled"`)))
	if res.status != 400 || res.errCode != "validation" {
		t.Fatalf("unknown status: got %d %s, want 400 validation", res.status, res.errCode)
	}
	if msg := errorMessage(t, res.body); msg != "status must be planned or done" {
		t.Errorf("unknown status: message = %q", msg)
	}
	if _, ok := f.trip(hol, newTrip); ok {
		t.Errorf("a cancelled trip was stored")
	}
	res = run(t, seeded(), request{method: "DELETE", resource: "/holidays/{holidayId}/{kind}/{id}", sub: me,
		params: map[string]string{"holidayId": hol, "kind": "purchases", "id": trip}})
	if msg := errorMessage(t, res.body); msg != "kind must be attendees, meals, trips or stock-changes" {
		t.Errorf("unsupported delete kind: message = %q, want it to name trips", msg)
	}
}

func TestInternalErrors(t *testing.T) {
	routes := memberRoutes(hol)
	routes["list holidays"] = request{method: "GET", resource: "/holidays"}
	routes["create holiday"] = request{method: "PUT", resource: "/holidays/{holidayId}", params: holidayParams(missing), body: validHoliday}
	secret := errors.New("dynamodb exploded: table meal-planner-test-data PK=HOLIDAY#secret")
	for route, req := range routes {
		t.Run(route, func(t *testing.T) {
			f := seeded()
			f.err = secret
			req.sub = me
			res := run(t, f, req)
			if res.status != 500 || res.errCode != "internal" {
				t.Fatalf("got %d %s, want 500 internal", res.status, res.errCode)
			}
			if strings.Contains(res.body, "dynamodb") || strings.Contains(res.body, "secret") {
				t.Errorf("body %s leaks the error", res.body)
			}
			if !strings.Contains(res.log["error"].(string), "exploded") {
				t.Errorf("log %v lacks the error", res.log)
			}
		})
	}
}

func TestUnauthenticated(t *testing.T) {
	res := run(t, seeded(), request{method: "GET", resource: "/holidays"})
	if res.status != 401 || res.errCode != "unauthorized" {
		t.Errorf("got %d %s, want 401 unauthorized", res.status, res.errCode)
	}
}

func TestUnknownRoute(t *testing.T) {
	for _, req := range []request{
		{method: "POST", resource: "/holidays", sub: me},
		{method: "GET", resource: "/nope", sub: me},
	} {
		res := run(t, seeded(), req)
		if res.status != 404 || res.errCode != "not-found" {
			t.Errorf("%s %s: got %d %s, want 404 not-found", req.method, req.resource, res.status, res.errCode)
		}
	}
}

func TestLogLine(t *testing.T) {
	f := seeded()
	res := run(t, f, request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
		body: `{"name":"Very Private Name","version":0}`, params: map[string]string{"holidayId": hol, "id": newAtt}})
	want := map[string]any{
		"msg": "request", "route": "PUT /holidays/{holidayId}/attendees/{id}", "holidayId": hol,
		"sub": me, "status": float64(200), "durationMs": float64(5),
	}
	for k, v := range want {
		if res.log[k] != v {
			t.Errorf("log %s = %v, want %v", k, res.log[k], v)
		}
	}
	line, _ := json.Marshal(res.log)
	for _, leak := range []string{"Very Private Name", "secret@example.com"} {
		if strings.Contains(string(line), leak) {
			t.Errorf("log line %s contains %q", line, leak)
		}
	}
}

const (
	purchase    = "01936b2e-7f1a-7c3d-8e4f-0000000000b3"
	newPurchase = "01936b2e-7f1a-7c3d-8e4f-0000000000b4"
	purchaseSK  = model.StockPrefix + purchase
)

// purchaseBody is a purchase of 4 of `ingredient` on tripID at version.
func purchaseBody(tripID string, version int) string {
	return fmt.Sprintf(`{"kind":"purchase","tripId":%q,"ingredientId":%q,"quantity":4,"version":%d}`, tripID, ingredient, version)
}

// seededWithPurchase is seeded() plus a purchase on `trip` at version 2.
func seededWithPurchase() *fakeStore {
	f := seeded()
	f.addPurchase(hol, purchase, trip, 2)
	return f
}

func TestPurchases(t *testing.T) {
	t.Run("create", func(t *testing.T) {
		f := seeded()
		res := run(t, f, putStock(newPurchase, purchaseBody(trip, 0)))
		if res.status != 200 {
			t.Fatalf("status = %d (body %s)", res.status, res.body)
		}
		want := `{"id":"` + newPurchase + `","kind":"purchase","tripId":"` + trip + `","ingredientId":"` + ingredient +
			`","quantity":4,"version":1,"updatedAt":"` + fakeNow + `","updatedBy":"` + me + `"}`
		if res.body != want {
			t.Errorf("body = %s, want %s", res.body, want)
		}
		stored, av, ok := f.stockChange(hol, newPurchase)
		if !ok || stored.Type != model.TypeStockChange || stored.Kind != model.StockChangePurchase || stored.TripID != trip || stored.Version != 1 {
			t.Errorf("stored = %+v", stored)
		}
		if av["at"] != nil || av["note"] != nil {
			t.Errorf("stored attributes = %v, want no at or note", av)
		}
	})
	t.Run("update", func(t *testing.T) {
		f := seededWithPurchase()
		res := run(t, f, request{method: "PUT", resource: stockResource, sub: friend, params: mealParams(hol, purchase),
			body: purchaseBody(trip, 2)})
		if res.status != 200 {
			t.Fatalf("status = %d (body %s)", res.status, res.body)
		}
		if stored, _, _ := f.stockChange(hol, purchase); stored.Version != 3 || stored.Quantity != 4 || stored.TripID != trip || stored.UpdatedBy != friend {
			t.Errorf("stored = %+v", stored)
		}
	})
	t.Run("delete", func(t *testing.T) {
		f := seededWithPurchase()
		res := run(t, f, request{method: "DELETE", resource: stockResource, sub: me, params: mealParams(hol, purchase)})
		if res.status != 204 {
			t.Fatalf("status = %d (body %s)", res.status, res.body)
		}
		if f.has(holPK, purchaseSK) || !f.has(holPK, stockSK) || !f.has(holPK, tripSK) {
			t.Errorf("wrong items deleted")
		}
	})
	t.Run("stale update", func(t *testing.T) {
		f := seededWithPurchase()
		res := run(t, f, putStock(purchase, purchaseBody(trip, 1)))
		if res.status != 409 || res.errCode != "version-conflict" {
			t.Fatalf("got %d %s, want 409 version-conflict (body %s)", res.status, res.errCode, res.body)
		}
		current := string(decode[map[string]json.RawMessage](t, res.body)["current"])
		for _, want := range []string{`"kind":"purchase"`, `"tripId":"` + trip + `"`, `"version":2`} {
			if !strings.Contains(current, want) {
				t.Errorf("current = %s, want it to contain %s", current, want)
			}
		}
	})
}

func TestPurchaseFixedAttributes(t *testing.T) {
	tests := []struct {
		name string
		id   string
		body string
		want string
	}{
		{name: "change a purchase's trip", id: purchase, body: purchaseBody(newTrip, 2),
			want: "a purchase's trip can't be changed"},
		{name: "make a purchase a manual change", id: purchase,
			body: `{"kind":"add","at":"2026-12-21T10:00","ingredientId":"` + ingredient + `","quantity":4,"version":2}`,
			want: "a stock change's kind can't be changed"},
		{name: "make a manual change a purchase", id: stock, body: purchaseBody(trip, 2),
			want: "a stock change's kind can't be changed"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := seededWithPurchase()
			_, before, _ := f.stockChange(hol, tt.id)
			res := run(t, f, putStock(tt.id, tt.body))
			if res.status != 400 || res.errCode != "validation" {
				t.Fatalf("got %d %s, want 400 validation (body %s)", res.status, res.errCode, res.body)
			}
			if msg := errorMessage(t, res.body); msg != tt.want {
				t.Errorf("message = %q, want %q", msg, tt.want)
			}
			if _, after, _ := f.stockChange(hol, tt.id); !reflect.DeepEqual(after, before) {
				t.Errorf("stored = %v, want it unchanged from %v", after, before)
			}
		})
	}
}

func TestFinishAndReopenTrip(t *testing.T) {
	f := seeded()
	body := func(status string, version int) string {
		return fmt.Sprintf(`{"name":"Big shop","at":"2026-12-21T10:00","sections":["pantry"],"status":%q,"version":%d}`, status, version)
	}
	res := run(t, f, putTrip(trip, body("done", 2)))
	if res.status != 200 {
		t.Fatalf("finish: status = %d (body %s)", res.status, res.body)
	}
	if s := decode[model.ShoppingTrip](t, res.body); s.Status != model.TripDone || s.Version != 3 {
		t.Errorf("finished trip = %+v", s)
	}
	if stored, _ := f.trip(hol, trip); stored.Status != model.TripDone {
		t.Errorf("stored = %+v, want done", stored)
	}
	res = run(t, f, putTrip(trip, body("planned", 3)))
	if res.status != 200 {
		t.Fatalf("reopen: status = %d (body %s)", res.status, res.body)
	}
	if stored, _ := f.trip(hol, trip); stored.Status != model.TripPlanned || stored.Version != 4 {
		t.Errorf("stored = %+v, want planned at version 4", stored)
	}
	res = run(t, f, putTrip(trip, body("done", 3)))
	if res.status != 409 || res.errCode != "version-conflict" {
		t.Errorf("stale finish: got %d %s, want 409 version-conflict", res.status, res.errCode)
	}
	res = run(t, f, putTrip(newTrip, body("done", 0)))
	if res.status != 200 {
		t.Errorf("create a done trip: status = %d (body %s)", res.status, res.body)
	}
}

// shopSectionsJSON is every shop section as a JSON array, as a trip covering
// them all is written.
func shopSectionsJSON() string {
	b, err := json.Marshal(model.ShopSections)
	if err != nil {
		panic(err)
	}
	return string(b)
}

// A note over 500 characters after trimming is refused, naming the field.
func TestAttendeeNoteTooLong(t *testing.T) {
	f := seeded()
	res := run(t, f, request{method: "PUT", resource: "/holidays/{holidayId}/attendees/{id}", sub: me,
		body:   `{"name":"A","note":"` + strings.Repeat("é", 501) + `","version":0}`,
		params: map[string]string{"holidayId": hol, "id": newAtt}})
	if res.status != 400 || res.errCode != "validation" {
		t.Fatalf("got %d %s, want 400 validation (body %s)", res.status, res.errCode, res.body)
	}
	if msg := errorMessage(t, res.body); msg != "note must be at most 500 characters" {
		t.Errorf("message = %q", msg)
	}
}

// cookList is a JSON list of n distinct attendee IDs.
func cookList(n int) string {
	ids := make([]string, n)
	for i := range ids {
		ids[i] = fmt.Sprintf(`"01936b2e-7f1a-7c3d-8e4f-%012x"`, i+1)
	}
	return "[" + strings.Join(ids, ",") + "]"
}

// A mealtime's cooks are checked as its attendees are, and the message names
// the field.
func TestMealCookValidationMessages(t *testing.T) {
	put := func(cooks string) request {
		return request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me, params: mealParams(hol, newMeal),
			body: mealBody("mealtimes", `[{"id":"`+mt1+`","at":"2027-01-01T18:00","attendeeIds":[],"cookIds":`+cooks+`}]`)}
	}
	for cooks, want := range map[string]string{
		`["` + att + `","` + att + `"]`: "mealtimes[0].cookIds[1]",
		`["sam"]`:                       "mealtimes[0].cookIds[0]",
		cookList(101):                   "mealtimes[0].cookIds",
	} {
		res := run(t, seeded(), put(cooks))
		if res.status != 400 {
			t.Errorf("cooks %.40s: status = %d, want 400", cooks, res.status)
		}
		if msg := errorMessage(t, res.body); !strings.Contains(msg, want) {
			t.Errorf("cooks %.40s: message = %q, want it to name %s", cooks, msg, want)
		}
	}
}

// Cooks are only a label: one who isn't eating is accepted and stored. A
// mealtime that leaves the list out, or sends it empty, is stored with none
// (nil, so no attribute).
func TestMealCooksAreStored(t *testing.T) {
	f := seeded()
	body := `{"name":"Dinner","slot":"dinner","recipeId":null,"mealtimes":[` +
		`{"id":"` + mt1 + `","at":"2027-01-01T18:00","attendeeIds":["` + att + `"],"cookIds":["` + newAtt + `"]},` +
		`{"id":"` + mt2 + `","at":"2027-01-02T18:00","attendeeIds":["` + att + `"]},` +
		`{"id":"` + mt3 + `","at":"2027-01-03T18:00","attendeeIds":[],"cookIds":[]}],"version":0}`
	res := run(t, f, request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me, body: body, params: mealParams(hol, newMeal)})
	if res.status != 200 {
		t.Fatalf("got %d %s, want 200", res.status, res.body)
	}
	if !strings.Contains(res.body, `"attendeeIds":["`+att+`"],"cookIds":["`+newAtt+`"]`) ||
		!strings.Contains(res.body, `"id":"`+mt2+`","at":"2027-01-02T18:00","attendeeIds":["`+att+`"],"cookIds":[]`) {
		t.Errorf("body = %s", res.body)
	}
	stored, ok := f.meal(hol, newMeal)
	if !ok || !slices.Equal(stored.Mealtimes[0].CookIDs, []string{newAtt}) {
		t.Errorf("stored = %+v (%v)", stored, ok)
	}
	raw := f.items[model.Key{PK: model.HolidayPK(hol), SK: model.MealPrefix + newMeal}]["mealtimes"].(*types.AttributeValueMemberL).Value
	for i, want := range []bool{true, false, false} {
		if _, has := raw[i].(*types.AttributeValueMemberM).Value["cookIds"]; has != want {
			t.Errorf("mealtime %d: cookIds attribute = %v, want %v", i, has, want)
		}
	}
}

// Help yourself is only a label: it's accepted with cooks and with no eaters,
// and stored only when true. A mealtime that leaves it out is stored as false.
func TestMealHelpYourselfIsStored(t *testing.T) {
	f := seeded()
	body := `{"name":"Dinner","slot":"dinner","recipeId":null,"mealtimes":[` +
		`{"id":"` + mt1 + `","at":"2027-01-01T18:00","attendeeIds":["` + att + `"],"cookIds":["` + newAtt + `"],"helpYourself":true},` +
		`{"id":"` + mt2 + `","at":"2027-01-02T18:00","attendeeIds":[],"cookIds":[],"helpYourself":true},` +
		`{"id":"` + mt3 + `","at":"2027-01-03T18:00","attendeeIds":["` + att + `"],"cookIds":[]}],"version":0}`
	res := run(t, f, request{method: "PUT", resource: "/holidays/{holidayId}/meals/{id}", sub: me, body: body, params: mealParams(hol, newMeal)})
	if res.status != 200 {
		t.Fatalf("got %d %s, want 200", res.status, res.body)
	}
	if !strings.Contains(res.body, `"cookIds":["`+newAtt+`"],"helpYourself":true`) ||
		!strings.Contains(res.body, `"attendeeIds":[],"cookIds":[],"helpYourself":true`) ||
		!strings.Contains(res.body, `"id":"`+mt3+`","at":"2027-01-03T18:00","attendeeIds":["`+att+`"],"cookIds":[],"helpYourself":false`) {
		t.Errorf("body = %s", res.body)
	}
	stored, ok := f.meal(hol, newMeal)
	if !ok || !stored.Mealtimes[0].HelpYourself || !stored.Mealtimes[1].HelpYourself || stored.Mealtimes[2].HelpYourself {
		t.Errorf("stored = %+v (%v)", stored, ok)
	}
	raw := f.items[model.Key{PK: model.HolidayPK(hol), SK: model.MealPrefix + newMeal}]["mealtimes"].(*types.AttributeValueMemberL).Value
	for i, want := range []bool{true, true, false} {
		if _, has := raw[i].(*types.AttributeValueMemberM).Value["helpYourself"]; has != want {
			t.Errorf("mealtime %d: helpYourself attribute = %v, want %v", i, has, want)
		}
	}
}

const (
	notGetting    = "01936b2e-7f1a-7c3d-8e4f-0000000000b5"
	newNotGetting = "01936b2e-7f1a-7c3d-8e4f-0000000000b6"
)

// notGettingBody marks `ingredient` as not getting on tripID at version.
func notGettingBody(tripID string, version int) string {
	return fmt.Sprintf(`{"kind":"notGetting","tripId":%q,"ingredientId":%q,"version":%d}`, tripID, ingredient, version)
}

// seededWithNotGetting is seeded() plus a purchase and a not getting change
// on `trip`, each at version 2.
func seededWithNotGetting() *fakeStore {
	f := seededWithPurchase()
	f.addNotGetting(hol, notGetting, trip, 2)
	return f
}

func TestNotGetting(t *testing.T) {
	t.Run("create", func(t *testing.T) {
		f := seeded()
		res := run(t, f, putStock(newNotGetting, notGettingBody(trip, 0)))
		if res.status != 200 {
			t.Fatalf("status = %d (body %s)", res.status, res.body)
		}
		want := `{"id":"` + newNotGetting + `","kind":"notGetting","tripId":"` + trip + `","ingredientId":"` + ingredient +
			`","version":1,"updatedAt":"` + fakeNow + `","updatedBy":"` + me + `"}`
		if res.body != want {
			t.Errorf("body = %s, want %s", res.body, want)
		}
		stored, av, ok := f.stockChange(hol, newNotGetting)
		if !ok || stored.Type != model.TypeStockChange || stored.Kind != model.StockChangeNotGetting || stored.TripID != trip ||
			stored.IngredientID != ingredient || stored.Version != 1 {
			t.Errorf("stored = %+v", stored)
		}
		if av["at"] != nil || av["note"] != nil || av["quantity"] != nil {
			t.Errorf("stored attributes = %v, want no at, note or quantity", av)
		}
	})
	t.Run("read back", func(t *testing.T) {
		f := seededWithNotGetting()
		res := run(t, f, putStock(notGetting, notGettingBody(trip, 1)))
		if res.status != 409 || res.errCode != "version-conflict" {
			t.Fatalf("got %d %s, want 409 version-conflict (body %s)", res.status, res.errCode, res.body)
		}
		current := string(decode[map[string]json.RawMessage](t, res.body)["current"])
		for _, want := range []string{`"kind":"notGetting"`, `"tripId":"` + trip + `"`, `"version":2`} {
			if !strings.Contains(current, want) {
				t.Errorf("current = %s, want it to contain %s", current, want)
			}
		}
		if strings.Contains(current, `"quantity"`) {
			t.Errorf("current = %s, want no quantity", current)
		}
	})
	t.Run("update", func(t *testing.T) {
		f := seededWithNotGetting()
		res := run(t, f, request{method: "PUT", resource: stockResource, sub: friend, params: mealParams(hol, notGetting),
			body: notGettingBody(trip, 2)})
		if res.status != 200 {
			t.Fatalf("status = %d (body %s)", res.status, res.body)
		}
		if stored, _, _ := f.stockChange(hol, notGetting); stored.Version != 3 || stored.TripID != trip || stored.UpdatedBy != friend {
			t.Errorf("stored = %+v", stored)
		}
	})
	t.Run("delete", func(t *testing.T) {
		f := seededWithNotGetting()
		res := run(t, f, request{method: "DELETE", resource: stockResource, sub: me, params: mealParams(hol, notGetting)})
		if res.status != 204 {
			t.Fatalf("status = %d (body %s)", res.status, res.body)
		}
		if f.has(holPK, model.StockPrefix+notGetting) || !f.has(holPK, purchaseSK) {
			t.Errorf("wrong items deleted")
		}
	})
}

func TestNotGettingFixedAttributes(t *testing.T) {
	tests := []struct {
		name string
		id   string
		body string
		want string
	}{
		{name: "change its trip", id: notGetting, body: notGettingBody(newTrip, 2),
			want: "a not getting change's trip can't be changed"},
		{name: "make it a purchase", id: notGetting, body: purchaseBody(trip, 2),
			want: "a stock change's kind can't be changed"},
		{name: "make a purchase not getting", id: purchase, body: notGettingBody(trip, 2),
			want: "a stock change's kind can't be changed"},
		{name: "make a manual change not getting", id: stock, body: notGettingBody(trip, 2),
			want: "a stock change's kind can't be changed"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := seededWithNotGetting()
			_, before, _ := f.stockChange(hol, tt.id)
			res := run(t, f, putStock(tt.id, tt.body))
			if res.status != 400 || res.errCode != "validation" {
				t.Fatalf("got %d %s, want 400 validation (body %s)", res.status, res.errCode, res.body)
			}
			if msg := errorMessage(t, res.body); msg != tt.want {
				t.Errorf("message = %q, want %q", msg, tt.want)
			}
			if _, after, _ := f.stockChange(hol, tt.id); !reflect.DeepEqual(after, before) {
				t.Errorf("stored = %v, want it unchanged from %v", after, before)
			}
		})
	}
}
