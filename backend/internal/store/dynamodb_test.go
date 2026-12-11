package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"github.com/jarrod-lowe/meal-planner/backend/internal/model"
)

// The store tests run against DynamoDB Local (`make test-go` starts it).
// Each run uses its own table, with the keys and GSI of DESIGN §4.
var (
	testClient *dynamodb.Client
	testTable  string
)

var fixedNow = time.Date(2026, 11, 28, 1, 2, 3, 456_000_000, time.UTC)

const fixedNowString = "2026-11-28T01:02:03.456Z"

func TestMain(m *testing.M) {
	endpoint := os.Getenv("DYNAMODB_ENDPOINT")
	if endpoint == "" {
		fmt.Fprintln(os.Stderr, "DYNAMODB_ENDPOINT is not set. The store tests need DynamoDB Local: run `make test-go`.")
		os.Exit(1)
	}
	testClient = dynamodb.New(dynamodb.Options{
		Region:       "ap-southeast-2",
		BaseEndpoint: aws.String(endpoint),
		Credentials:  credentials.NewStaticCredentialsProvider("local", "local", ""),
	})
	testTable = "meal-planner-store-test-" + strconv.FormatInt(time.Now().UnixNano(), 36)
	ctx := context.Background()
	if err := createTable(ctx, testClient, testTable); err != nil {
		fmt.Fprintf(os.Stderr, "creating table %s: %v\n", testTable, err)
		os.Exit(1)
	}
	code := m.Run()
	if _, err := testClient.DeleteTable(ctx, &dynamodb.DeleteTableInput{TableName: aws.String(testTable)}); err != nil {
		fmt.Fprintf(os.Stderr, "deleting table %s: %v\n", testTable, err)
	}
	os.Exit(code)
}

func createTable(ctx context.Context, client *dynamodb.Client, name string) error {
	attr := func(n string) types.AttributeDefinition {
		return types.AttributeDefinition{AttributeName: aws.String(n), AttributeType: types.ScalarAttributeTypeS}
	}
	key := func(n string, t types.KeyType) types.KeySchemaElement {
		return types.KeySchemaElement{AttributeName: aws.String(n), KeyType: t}
	}
	_, err := client.CreateTable(ctx, &dynamodb.CreateTableInput{
		TableName:            aws.String(name),
		BillingMode:          types.BillingModePayPerRequest,
		AttributeDefinitions: []types.AttributeDefinition{attr("PK"), attr("SK"), attr("GSI1PK"), attr("GSI1SK")},
		KeySchema:            []types.KeySchemaElement{key("PK", types.KeyTypeHash), key("SK", types.KeyTypeRange)},
		GlobalSecondaryIndexes: []types.GlobalSecondaryIndex{{
			IndexName:  aws.String(GSI1),
			KeySchema:  []types.KeySchemaElement{key("GSI1PK", types.KeyTypeHash), key("GSI1SK", types.KeyTypeRange)},
			Projection: &types.Projection{ProjectionType: types.ProjectionTypeKeysOnly},
		}},
	})
	if err != nil {
		return err
	}
	return dynamodb.NewTableExistsWaiter(client).Wait(ctx, &dynamodb.DescribeTableInput{TableName: aws.String(name)}, time.Minute)
}

func newTestStore(t *testing.T) *DynamoDB {
	t.Helper()
	// Read again here, not only in TestMain: go test's cache only notices
	// environment reads made while tests run, so this stops a cached pass
	// standing in for a run without DynamoDB Local.
	if os.Getenv("DYNAMODB_ENDPOINT") == "" {
		t.Fatal("DYNAMODB_ENDPOINT is not set; run `make test-go`")
	}
	s := New(testClient, testTable)
	s.now = func() time.Time { return fixedNow }
	return s
}

var idCounter atomic.Int64

// newID returns a UUID-shaped ID unique within the test run.
func newID() string {
	n := idCounter.Add(1)
	return fmt.Sprintf("01936b2e-7f1a-7c3d-8e4f-%012x", n)
}

func newHoliday(id, name, start string) *model.Holiday {
	return &model.Holiday{ID: id, Name: name, TimeZone: "Pacific/Auckland", StartDate: start, EndDate: "2027-01-31"}
}

func newAttendee(holidayID, name string, version int) *model.Attendee {
	a := &model.Attendee{ID: newID(), Name: name, Versioned: model.Versioned{Version: version}}
	a.SetKeys(holidayID)
	return a
}

func mustCreateHoliday(t *testing.T, s *DynamoDB, creator string) *model.Holiday {
	t.Helper()
	h := newHoliday(newID(), "Summer", "2026-12-20")
	if err := s.CreateHoliday(context.Background(), h, creator); err != nil {
		t.Fatalf("CreateHoliday() error = %v", err)
	}
	return h
}

func mustPut(t *testing.T, s *DynamoDB, item Item, by string) {
	t.Helper()
	if err := s.Put(context.Background(), item, by); err != nil {
		t.Fatalf("Put(%+v) error = %v", item.Keys(), err)
	}
}

func addMember(t *testing.T, s *DynamoDB, holidayID, sub string) {
	t.Helper()
	m := &model.Member{UserSub: sub}
	m.SetKeys(holidayID)
	mustPut(t, s, m, "creator")
}

func TestPutVersionConditions(t *testing.T) {
	ctx := context.Background()
	tests := []struct {
		name string
		// setup stores the item first, at version 1, when true.
		existing    bool
		bumps       int // extra updates after setup
		putVersion  int
		wantErr     error
		wantVersion int
		// wantCurrent is the stored version a conflict should report, or 0
		// for none.
		wantCurrent int
	}{
		{name: "create", putVersion: 0, wantVersion: 1},
		{name: "create existing", existing: true, putVersion: 0, wantErr: ErrAlreadyExists},
		{name: "update at the stored version", existing: true, putVersion: 1, wantVersion: 2},
		{name: "update after other updates", existing: true, bumps: 2, putVersion: 3, wantVersion: 4},
		{name: "update with a stale version", existing: true, bumps: 2, putVersion: 1, wantErr: ErrVersionConflict, wantCurrent: 3},
		{name: "update with a future version", existing: true, putVersion: 5, wantErr: ErrVersionConflict, wantCurrent: 1},
		{name: "update a missing item", putVersion: 1, wantErr: ErrVersionConflict},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			holidayID := newID()
			a := newAttendee(holidayID, "Sam", 0)
			if tt.existing {
				mustPut(t, s, a, "setup")
				for range tt.bumps {
					mustPut(t, s, a, "setup")
				}
			}
			put := &model.Attendee{ID: a.ID, Name: "Sam renamed", Versioned: model.Versioned{Version: tt.putVersion}}
			put.SetKeys(holidayID)
			err := s.Put(ctx, put, "caller")

			if tt.wantErr != nil {
				if !errors.Is(err, tt.wantErr) {
					t.Fatalf("Put() error = %v, want %v", err, tt.wantErr)
				}
				if tt.wantErr == ErrVersionConflict {
					var conflict *VersionConflictError
					if !errors.As(err, &conflict) {
						t.Fatalf("error %v is not a *VersionConflictError", err)
					}
					if tt.wantCurrent == 0 {
						if conflict.Current != nil {
							t.Errorf("Current = %+v, want nil", conflict.Current)
						}
					} else {
						cur, ok := conflict.Current.(*model.Attendee)
						if !ok {
							t.Fatalf("Current = %T, want *model.Attendee", conflict.Current)
						}
						if cur.Version != tt.wantCurrent || cur.Name != "Sam" || cur.ID != a.ID {
							t.Errorf("Current = %+v, want version %d of %q", cur, tt.wantCurrent, "Sam")
						}
					}
				}
				var stored model.Attendee
				switch err := s.Get(ctx, model.Key{PK: a.PK, SK: a.SK}, &stored); {
				case tt.existing && err != nil:
					t.Fatalf("Get() error = %v", err)
				case tt.existing && stored.Name != "Sam":
					t.Errorf("stored name = %q, want it unchanged", stored.Name)
				case !tt.existing && !errors.Is(err, ErrNotFound):
					t.Errorf("Get() error = %v, want ErrNotFound", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("Put() error = %v", err)
			}
			want := model.Versioned{Version: tt.wantVersion, UpdatedAt: fixedNowString, UpdatedBy: "caller"}
			if put.Versioned != want {
				t.Errorf("item after Put() = %+v, want %+v", put.Versioned, want)
			}
			var stored model.Attendee
			if err := s.Get(ctx, model.Key{PK: a.PK, SK: a.SK}, &stored); err != nil {
				t.Fatalf("Get() error = %v", err)
			}
			if stored.Versioned != want || stored.Name != "Sam renamed" || stored.Type != model.TypeAttendee {
				t.Errorf("stored = %+v, want %+v named %q", stored, want, "Sam renamed")
			}
		})
	}
}

func TestPutRejectsBadItems(t *testing.T) {
	s := newTestStore(t)
	noKeys := &model.Attendee{ID: newID(), Name: "x"}
	if err := s.Put(context.Background(), noKeys, "c"); err == nil {
		t.Errorf("Put() without keys succeeded")
	}
	negative := newAttendee(newID(), "x", -1)
	if err := s.Put(context.Background(), negative, "c"); err == nil {
		t.Errorf("Put() with a negative version succeeded")
	}
}

func TestGetAndDelete(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	holidayID := newID()
	a := newAttendee(holidayID, "Sam", 0)
	key := model.Key{PK: a.PK, SK: a.SK}

	var got model.Attendee
	if err := s.Get(ctx, key, &got); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Get() of a missing item error = %v, want ErrNotFound", err)
	}
	mustPut(t, s, a, "c")
	if err := s.Get(ctx, key, &got); err != nil || got.Name != "Sam" {
		t.Fatalf("Get() = %+v, %v", got, err)
	}
	for i := range 2 { // the second delete is of a missing item
		if err := s.Delete(ctx, key); err != nil {
			t.Fatalf("Delete() #%d error = %v", i+1, err)
		}
	}
	if err := s.Get(ctx, key, &got); !errors.Is(err, ErrNotFound) {
		t.Errorf("Get() after Delete() error = %v, want ErrNotFound", err)
	}
}

// Put keeps an attendee's custom initials, and an attendee without them
// stores none.
func TestPutAttendeeInitials(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	holidayID := newID()
	with := newAttendee(holidayID, "Sam", 0)
	with.Initials = "sj"
	without := newAttendee(holidayID, "Alex", 0)
	mustPut(t, s, with, "c")
	mustPut(t, s, without, "c")

	var got model.Attendee
	if err := s.Get(ctx, model.Key{PK: with.PK, SK: with.SK}, &got); err != nil || got.Initials != "sj" {
		t.Errorf("Get() = %+v, %v, want initials sj", got, err)
	}
	got = model.Attendee{}
	if err := s.Get(ctx, model.Key{PK: without.PK, SK: without.SK}, &got); err != nil || got.Initials != "" {
		t.Errorf("Get() = %+v, %v, want no initials", got, err)
	}
}

func TestCreateHoliday(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	h := newHoliday(newID(), "Summer", "2026-12-20")
	if err := s.CreateHoliday(ctx, h, "creator"); err != nil {
		t.Fatalf("CreateHoliday() error = %v", err)
	}
	want := model.Versioned{Version: 1, UpdatedAt: fixedNowString, UpdatedBy: "creator"}
	if h.Versioned != want {
		t.Errorf("holiday after CreateHoliday() = %+v, want %+v", h.Versioned, want)
	}

	got, err := s.GetHoliday(ctx, h.ID)
	if err != nil {
		t.Fatalf("GetHoliday() error = %v", err)
	}
	if got.Name != "Summer" || got.Versioned != want || got.Type != model.TypeHoliday {
		t.Errorf("GetHoliday() = %+v", got)
	}

	var member model.Member
	if err := s.Get(ctx, model.Key{PK: model.HolidayPK(h.ID), SK: model.MemberPrefix + "creator"}, &member); err != nil {
		t.Fatalf("Get(member) error = %v", err)
	}
	if member.UserSub != "creator" || member.GSI1PK != "USER#creator" || member.GSI1SK != model.HolidayPK(h.ID) || member.Versioned != want {
		t.Errorf("member = %+v", member)
	}

	again := newHoliday(h.ID, "Other", "2026-12-21")
	if err := s.CreateHoliday(ctx, again, "someone-else"); !errors.Is(err, ErrAlreadyExists) {
		t.Errorf("second CreateHoliday() error = %v, want ErrAlreadyExists", err)
	}
	if got, _ := s.GetHoliday(ctx, h.ID); got.Name != "Summer" {
		t.Errorf("holiday after a failed create = %+v, want it unchanged", got)
	}
	if ok, _ := s.IsMember(ctx, h.ID, "someone-else"); ok {
		t.Errorf("failed create added its caller as a member")
	}
}

func TestGetHolidayNotFound(t *testing.T) {
	s := newTestStore(t)
	if _, err := s.GetHoliday(context.Background(), newID()); !errors.Is(err, ErrNotFound) {
		t.Errorf("GetHoliday() error = %v, want ErrNotFound", err)
	}
}

func TestIsMember(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	h := mustCreateHoliday(t, s, "creator")
	addMember(t, s, h.ID, "friend")
	tests := []struct {
		name      string
		holidayID string
		sub       string
		want      bool
	}{
		{name: "creator", holidayID: h.ID, sub: "creator", want: true},
		{name: "added member", holidayID: h.ID, sub: "friend", want: true},
		{name: "stranger", holidayID: h.ID, sub: "stranger"},
		{name: "missing holiday", holidayID: newID(), sub: "creator"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := s.IsMember(ctx, tt.holidayID, tt.sub)
			if err != nil {
				t.Fatalf("IsMember() error = %v", err)
			}
			if got != tt.want {
				t.Errorf("IsMember() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestCountMembers(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	s.pageSize = 2 // force pagination
	h := mustCreateHoliday(t, s, "creator")
	// Attendees share the partition but aren't members.
	for range 3 {
		mustPut(t, s, newAttendee(h.ID, "Sam", 0), "creator")
	}
	count := func() int {
		t.Helper()
		n, err := s.CountMembers(ctx, h.ID)
		if err != nil {
			t.Fatalf("CountMembers() error = %v", err)
		}
		return n
	}
	if n := count(); n != 1 {
		t.Errorf("CountMembers() = %d, want 1", n)
	}
	for _, sub := range []string{"a", "b", "c", "d"} {
		addMember(t, s, h.ID, sub)
	}
	if n := count(); n != 5 {
		t.Errorf("CountMembers() = %d, want 5", n)
	}
	if err := s.Delete(ctx, model.Key{PK: model.HolidayPK(h.ID), SK: model.MemberPrefix + "a"}); err != nil {
		t.Fatal(err)
	}
	if n := count(); n != 4 {
		t.Errorf("CountMembers() after a delete = %d, want 4", n)
	}
	if n, err := s.CountMembers(ctx, newID()); err != nil || n != 0 {
		t.Errorf("CountMembers() of a missing holiday = %d, %v; want 0", n, err)
	}
}

func TestLoadHoliday(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	s.pageSize = 3 // force pagination
	h := mustCreateHoliday(t, s, "creator")
	addMember(t, s, h.ID, "friend")
	names := []string{"Ann", "Bob", "Cat", "Dan", "Eve"}
	for _, n := range names {
		mustPut(t, s, newAttendee(h.ID, n, 0), "creator")
	}

	facts, err := s.LoadHoliday(ctx, h.ID)
	if err != nil {
		t.Fatalf("LoadHoliday() error = %v", err)
	}
	if facts.Holiday.ID != h.ID || facts.Holiday.Name != "Summer" || facts.Holiday.Version != 1 {
		t.Errorf("Holiday = %+v", facts.Holiday)
	}
	var gotNames []string
	for _, a := range facts.Attendees {
		gotNames = append(gotNames, a.Name)
	}
	sort.Strings(gotNames)
	if fmt.Sprint(gotNames) != fmt.Sprint(names) {
		t.Errorf("attendees = %v, want %v", gotNames, names)
	}
	var subs []string
	for _, m := range facts.Members {
		subs = append(subs, m.UserSub)
	}
	sort.Strings(subs)
	if fmt.Sprint(subs) != "[creator friend]" {
		t.Errorf("members = %v, want [creator friend]", subs)
	}
	if len(facts.Meals) != 0 {
		t.Errorf("meals = %+v, want none", facts.Meals)
	}
	if facts.Meals == nil || facts.Trips == nil || facts.StockChanges == nil {
		t.Errorf("empty kinds should be empty slices: %+v", facts)
	}

	if _, err := s.LoadHoliday(ctx, newID()); !errors.Is(err, ErrNotFound) {
		t.Errorf("LoadHoliday() of a missing holiday error = %v, want ErrNotFound", err)
	}
}

func TestDeleteHoliday(t *testing.T) {
	ctx := context.Background()
	tests := []struct {
		name      string
		attendees int
		members   int
	}{
		{name: "just created", attendees: 0, members: 0},
		{name: "exactly one batch", attendees: 23, members: 0}, // + META + creator = 25
		{name: "several batches", attendees: 60, members: 5},
		{name: "a full transaction", attendees: 3, members: 98}, // + creator = 99, + META = 100
		{name: "one member over a transaction", attendees: 3, members: 99},
		{name: "more members than one transaction", attendees: 30, members: 120},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			s.pageSize = 7 // force query pagination too
			h := mustCreateHoliday(t, s, "creator")
			for range tt.attendees {
				mustPut(t, s, newAttendee(h.ID, "Sam", 0), "creator")
			}
			for i := range tt.members {
				addMember(t, s, h.ID, "member-"+strconv.Itoa(i))
			}
			// Another holiday, which must survive.
			other := mustCreateHoliday(t, s, "creator")

			if err := s.DeleteHoliday(ctx, h.ID); err != nil {
				t.Fatalf("DeleteHoliday() error = %v", err)
			}
			items, err := s.QueryPartition(ctx, model.HolidayPK(h.ID))
			if err != nil {
				t.Fatalf("QueryPartition() error = %v", err)
			}
			if len(items) != 0 {
				t.Errorf("%d items left after DeleteHoliday()", len(items))
			}
			if _, err := s.GetHoliday(ctx, other.ID); err != nil {
				t.Errorf("other holiday: GetHoliday() error = %v", err)
			}
			// Deleting again is a no-op.
			if err := s.DeleteHoliday(ctx, h.ID); err != nil {
				t.Errorf("second DeleteHoliday() error = %v", err)
			}
		})
	}
}

// TestDeleteHolidayKeepsMembershipsUntilLast checks that a delete failing
// part way through leaves META and every member, so a member can retry it.
func TestDeleteHolidayKeepsMembershipsUntilLast(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	h := mustCreateHoliday(t, s, "creator")
	for range 60 {
		mustPut(t, s, newAttendee(h.ID, "Sam", 0), "creator")
	}
	const members = 5
	for i := range members {
		addMember(t, s, h.ID, "member-"+strconv.Itoa(i))
	}

	calls := 0
	s.beforeBatchWrite = func(requests []types.WriteRequest) error {
		for _, r := range requests {
			sk := r.DeleteRequest.Key["SK"].(*types.AttributeValueMemberS).Value
			if sk == model.MetaSK || strings.HasPrefix(sk, model.MemberPrefix) {
				t.Errorf("batch write deletes %s before the final transaction", sk)
			}
		}
		calls++
		if calls == 3 { // the last batch: 60 attendees = 25 + 25 + 10
			return errors.New("injected failure")
		}
		return nil
	}
	if err := s.DeleteHoliday(ctx, h.ID); err == nil {
		t.Fatal("DeleteHoliday() error = nil, want the injected failure")
	}
	if _, err := s.GetHoliday(ctx, h.ID); err != nil {
		t.Errorf("META after a failed delete: GetHoliday() error = %v", err)
	}
	n, err := s.CountMembers(ctx, h.ID)
	if err != nil || n != members+1 {
		t.Errorf("CountMembers() after a failed delete = %d, %v, want %d", n, err, members+1)
	}
	if ok, err := s.IsMember(ctx, h.ID, "creator"); err != nil || !ok {
		t.Errorf("IsMember(creator) after a failed delete = %v, %v", ok, err)
	}

	s.beforeBatchWrite = nil
	if err := s.DeleteHoliday(ctx, h.ID); err != nil {
		t.Fatalf("retried DeleteHoliday() error = %v", err)
	}
	items, err := s.QueryPartition(ctx, model.HolidayPK(h.ID))
	if err != nil {
		t.Fatalf("QueryPartition() error = %v", err)
	}
	if len(items) != 0 {
		t.Errorf("%d items left after the retried DeleteHoliday()", len(items))
	}
}

func TestListHolidays(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	s.pageSize = 40 // force GSI query pagination
	user := "lister-" + newID()

	const n = 130 // more than one BatchGetItem (100 keys)
	want := map[string]bool{}
	for range n {
		h := mustCreateHoliday(t, s, user)
		want[h.ID] = true
	}
	// A holiday the user was added to, rather than created.
	shared := mustCreateHoliday(t, s, "someone-else")
	addMember(t, s, shared.ID, user)
	want[shared.ID] = true
	// A holiday the user isn't in.
	mustCreateHoliday(t, s, "someone-else")
	// A membership whose META is gone, which is skipped.
	orphan := mustCreateHoliday(t, s, user)
	if err := s.Delete(ctx, model.Key{PK: model.HolidayPK(orphan.ID), SK: model.MetaSK}); err != nil {
		t.Fatal(err)
	}

	got, err := s.ListHolidays(ctx, user)
	if err != nil {
		t.Fatalf("ListHolidays() error = %v", err)
	}
	if len(got) != len(want) {
		t.Errorf("ListHolidays() returned %d holidays, want %d", len(got), len(want))
	}
	seen := map[string]bool{}
	for _, h := range got {
		if !want[h.ID] {
			t.Errorf("unexpected holiday %s", h.ID)
		}
		if seen[h.ID] {
			t.Errorf("holiday %s listed twice", h.ID)
		}
		seen[h.ID] = true
		if h.Name != "Summer" || h.Version != 1 {
			t.Errorf("holiday = %+v", h)
		}
	}

	none, err := s.ListHolidays(ctx, "nobody-"+newID())
	if err != nil || len(none) != 0 {
		t.Errorf("ListHolidays() for a user with no holidays = %v, %v", none, err)
	}
}

func TestLoadHolidayMeals(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	h := mustCreateHoliday(t, s, "creator")
	att := newAttendee(h.ID, "Ann", 0)
	mustPut(t, s, att, "creator")
	cook := newAttendee(h.ID, "Bob", 0)
	mustPut(t, s, cook, "creator")
	recipeID := newID()
	withRecipe := &model.Meal{ID: newID(), Name: "Dinner", Slot: model.MealSlotDinner, RecipeID: &recipeID,
		Mealtimes: []model.Mealtime{
			{ID: newID(), At: "2026-12-24T18:00", AttendeeIDs: []string{att.ID}, CookIDs: []string{cook.ID, att.ID}, HelpYourself: true},
			{ID: newID(), At: "2026-12-25T18:00", AttendeeIDs: []string{}},
		}}
	withRecipe.SetKeys(h.ID)
	noRecipe := &model.Meal{ID: newID(), Name: "Snacks", Slot: model.MealSlotSnacks,
		Mealtimes: []model.Mealtime{{ID: newID(), At: "2026-12-24T15:00", AttendeeIDs: []string{}}}}
	noRecipe.SetKeys(h.ID)
	mustPut(t, s, withRecipe, "creator")
	mustPut(t, s, noRecipe, "creator")

	facts, err := s.LoadHoliday(ctx, h.ID)
	if err != nil {
		t.Fatalf("LoadHoliday() error = %v", err)
	}
	if len(facts.Meals) != 2 || len(facts.Attendees) != 2 {
		t.Fatalf("meals = %+v, attendees = %+v", facts.Meals, facts.Attendees)
	}
	byID := map[string]model.Meal{}
	for _, m := range facts.Meals {
		byID[m.ID] = m
	}
	got := byID[withRecipe.ID]
	if got.RecipeID == nil || *got.RecipeID != recipeID || got.Version != 1 || got.Slot != model.MealSlotDinner ||
		len(got.Mealtimes) != 2 || got.Mealtimes[0].AttendeeIDs[0] != att.ID || got.Mealtimes[1].At != "2026-12-25T18:00" {
		t.Errorf("meal with recipe = %+v", got)
	}
	// Help yourself survives the round trip; a mealtime without it reads back false.
	if !got.Mealtimes[0].HelpYourself || got.Mealtimes[1].HelpYourself {
		t.Errorf("help yourself = %v, %v", got.Mealtimes[0].HelpYourself, got.Mealtimes[1].HelpYourself)
	}
	// Cooks survive the round trip; a mealtime without any reads back with none.
	if !slices.Equal(got.Mealtimes[0].CookIDs, []string{cook.ID, att.ID}) || len(got.Mealtimes[1].CookIDs) != 0 {
		t.Errorf("cooks = %v, %v", got.Mealtimes[0].CookIDs, got.Mealtimes[1].CookIDs)
	}
	got = byID[noRecipe.ID]
	if got.RecipeID != nil || got.Name != "Snacks" || len(got.Mealtimes) != 1 {
		t.Errorf("meal without recipe = %+v", got)
	}
	b, err := json.Marshal(facts)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if !strings.Contains(string(b), `"recipeId":null`) || strings.Contains(string(b), `"attendeeIds":null`) ||
		!strings.Contains(string(b), `"attendeeIds":[],"cookIds":[],"helpYourself":false`) {
		t.Errorf("JSON = %s", b)
	}
}

func newStockChange(holidayID string, kind model.StockChangeKind, quantity float64, version int) *model.StockChange {
	s := &model.StockChange{ID: newID(), Kind: kind, At: "2026-12-24T09:00", IngredientID: newID(), Quantity: quantity,
		Versioned: model.Versioned{Version: version}}
	s.SetKeys(holidayID)
	return s
}

func TestPutFixedAttributes(t *testing.T) {
	ctx := context.Background()
	kind := model.StockKindAttribute
	tests := []struct {
		name       string
		existing   bool
		bumps      int // extra updates after setup
		putKind    model.StockChangeKind
		putVersion int
		wantErr    error
		// wantCurrent is the stored version a conflict should report, or 0
		// for none.
		wantCurrent int
	}{
		{name: "create", putKind: model.StockChangeAdd, putVersion: 0},
		{name: "create existing", existing: true, putKind: model.StockChangeRemove, putVersion: 0, wantErr: ErrAlreadyExists},
		{name: "update with the same kind", existing: true, bumps: 1, putKind: model.StockChangeAdd, putVersion: 2},
		{name: "update with a different kind", existing: true, bumps: 1, putKind: model.StockChangeRemove, putVersion: 2, wantErr: ErrFixedAttribute},
		{name: "stale update with the same kind", existing: true, bumps: 1, putKind: model.StockChangeAdd, putVersion: 1, wantErr: ErrVersionConflict, wantCurrent: 2},
		{name: "stale update with a different kind", existing: true, bumps: 1, putKind: model.StockChangeRemove, putVersion: 1, wantErr: ErrVersionConflict, wantCurrent: 2},
		{name: "update a missing item", putKind: model.StockChangeAdd, putVersion: 1, wantErr: ErrVersionConflict},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newTestStore(t)
			holidayID := newID()
			orig := newStockChange(holidayID, model.StockChangeAdd, 2, 0)
			if tt.existing {
				mustPut(t, s, orig, "setup")
				for range tt.bumps {
					mustPut(t, s, orig, "setup")
				}
			}
			put := *orig
			put.Kind, put.Quantity, put.Versioned = tt.putKind, 5, model.Versioned{Version: tt.putVersion}
			err := s.Put(ctx, &put, "caller", kind)

			if tt.wantErr == nil {
				if err != nil {
					t.Fatalf("Put() error = %v", err)
				}
				var stored model.StockChange
				if err := s.Get(ctx, model.Key{PK: orig.PK, SK: orig.SK}, &stored); err != nil {
					t.Fatalf("Get() error = %v", err)
				}
				if stored.Version != tt.putVersion+1 || stored.Quantity != 5 || stored.Kind != tt.putKind || stored.UpdatedBy != "caller" {
					t.Errorf("stored = %+v, want version %d with quantity 5", stored, tt.putVersion+1)
				}
				return
			}
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("Put() error = %v, want %v", err, tt.wantErr)
			}
			if put.Version != tt.putVersion || put.UpdatedBy != "" {
				t.Errorf("item after a failed Put() = %+v, want its version metadata restored", put.Versioned)
			}
			switch tt.wantErr {
			case ErrFixedAttribute:
				if errors.Is(err, ErrVersionConflict) {
					t.Errorf("error %v also matches ErrVersionConflict", err)
				}
				if !strings.Contains(err.Error(), kind) {
					t.Errorf("error %q doesn't name %q", err, kind)
				}
			case ErrVersionConflict:
				var conflict *VersionConflictError
				if !errors.As(err, &conflict) {
					t.Fatalf("error %v is not a *VersionConflictError", err)
				}
				if tt.wantCurrent == 0 {
					if conflict.Current != nil {
						t.Errorf("Current = %+v, want nil", conflict.Current)
					}
					break
				}
				cur, ok := conflict.Current.(*model.StockChange)
				if !ok {
					t.Fatalf("Current = %T, want *model.StockChange", conflict.Current)
				}
				if cur.Version != tt.wantCurrent || cur.Kind != model.StockChangeAdd || cur.Quantity != 2 {
					t.Errorf("Current = %+v, want version %d of the original", cur, tt.wantCurrent)
				}
			}
			if tt.existing {
				var stored model.StockChange
				if err := s.Get(ctx, model.Key{PK: orig.PK, SK: orig.SK}, &stored); err != nil {
					t.Fatalf("Get() error = %v", err)
				}
				if stored.Kind != model.StockChangeAdd || stored.Quantity != 2 || stored.Version != 1+tt.bumps {
					t.Errorf("stored = %+v, want it unchanged", stored)
				}
			}
		})
	}
}

func TestPutFixedAttributeMissingFromItem(t *testing.T) {
	s := newTestStore(t)
	a := newAttendee(newID(), "Sam", 0)
	mustPut(t, s, a, "setup")
	if err := s.Put(context.Background(), a, "caller", "nonesuch"); err == nil || errors.Is(err, ErrFixedAttribute) {
		t.Errorf("Put() with a fixed attribute the item lacks: error = %v, want a plain error", err)
	}
}

func TestLoadHolidayStockChanges(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	h := mustCreateHoliday(t, s, "creator")
	add := newStockChange(h.ID, model.StockChangeAdd, 3, 0)
	add.Note = "Brought from home"
	remove := newStockChange(h.ID, model.StockChangeRemove, 1.5, 0)
	mustPut(t, s, add, "creator")
	mustPut(t, s, remove, "creator")
	mustPut(t, s, newAttendee(h.ID, "Ann", 0), "creator")

	facts, err := s.LoadHoliday(ctx, h.ID)
	if err != nil {
		t.Fatalf("LoadHoliday() error = %v", err)
	}
	if len(facts.StockChanges) != 2 || len(facts.Attendees) != 1 {
		t.Fatalf("stock changes = %+v, attendees = %+v", facts.StockChanges, facts.Attendees)
	}
	byID := map[string]model.StockChange{}
	for _, c := range facts.StockChanges {
		byID[c.ID] = c
	}
	for _, want := range []*model.StockChange{add, remove} {
		got := byID[want.ID]
		if got.Kind != want.Kind || got.At != want.At || got.IngredientID != want.IngredientID ||
			got.Quantity != want.Quantity || got.Note != want.Note || got.Version != 1 {
			t.Errorf("stock change = %+v, want %+v", got, *want)
		}
	}
	// Only the manual change with a note has one; attendees always have theirs.
	b, err := json.Marshal(facts.StockChanges)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if strings.Count(string(b), `"note"`) != 1 {
		t.Errorf("JSON = %s, want one note", b)
	}
}

func TestLoadHolidayTrips(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	h := mustCreateHoliday(t, s, "creator")
	big := &model.ShoppingTrip{ID: newID(), Name: "Big shop", At: "2026-12-21T10:00",
		Sections: slices.Clone(model.ShopSections), Status: model.TripPlanned}
	big.SetKeys(h.ID)
	corner := &model.ShoppingTrip{ID: newID(), Name: "Corner dairy", At: "2026-12-24T09:00",
		Sections: []model.ShopSection{model.ShopSectionDairy, model.ShopSectionBakery}, Status: model.TripPlanned}
	corner.SetKeys(h.ID)
	mustPut(t, s, big, "creator")
	mustPut(t, s, corner, "creator")
	mustPut(t, s, newStockChange(h.ID, model.StockChangeAdd, 1, 0), "creator")

	facts, err := s.LoadHoliday(ctx, h.ID)
	if err != nil {
		t.Fatalf("LoadHoliday() error = %v", err)
	}
	if len(facts.Trips) != 2 || len(facts.StockChanges) != 1 {
		t.Fatalf("trips = %+v, stock changes = %+v", facts.Trips, facts.StockChanges)
	}
	byID := map[string]model.ShoppingTrip{}
	for _, trip := range facts.Trips {
		byID[trip.ID] = trip
	}
	for _, want := range []*model.ShoppingTrip{big, corner} {
		got := byID[want.ID]
		if got.Name != want.Name || got.At != want.At || got.Status != model.TripPlanned || got.Version != 1 ||
			got.UpdatedBy != "creator" || !slices.Equal(got.Sections, want.Sections) {
			t.Errorf("trip = %+v, want %+v", got, *want)
		}
	}
	b, err := json.Marshal(facts)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if !strings.Contains(string(b), `"sections":["dairy","bakery"],"status":"planned"`) {
		t.Errorf("JSON = %s", b)
	}
}

func newPurchase(holidayID, tripID string, quantity float64) *model.StockChange {
	s := &model.StockChange{ID: newID(), Kind: model.StockChangePurchase, TripID: tripID, IngredientID: newID(), Quantity: quantity}
	s.SetKeys(holidayID)
	return s
}

func TestLoadHolidayPurchases(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	h := mustCreateHoliday(t, s, "creator")
	tripID := newID()
	p := newPurchase(h.ID, tripID, 4)
	mustPut(t, s, p, "creator")
	mustPut(t, s, newStockChange(h.ID, model.StockChangeAdd, 1, 0), "creator")

	var stored model.StockChange
	if err := s.Get(ctx, model.Key{PK: p.PK, SK: p.SK}, &stored); err != nil {
		t.Fatalf("Get() error = %v", err)
	}
	if stored != *p {
		t.Errorf("stored = %+v, want %+v", stored, *p)
	}

	facts, err := s.LoadHoliday(ctx, h.ID)
	if err != nil {
		t.Fatalf("LoadHoliday() error = %v", err)
	}
	if len(facts.StockChanges) != 2 {
		t.Fatalf("stock changes = %+v", facts.StockChanges)
	}
	i := slices.IndexFunc(facts.StockChanges, func(c model.StockChange) bool { return c.ID == p.ID })
	if i < 0 {
		t.Fatalf("stock changes = %+v, want the purchase", facts.StockChanges)
	}
	if got := facts.StockChanges[i]; got.Kind != model.StockChangePurchase || got.TripID != tripID || got.At != "" ||
		got.Quantity != 4 || got.Version != 1 {
		t.Errorf("purchase = %+v", got)
	}
}

func TestPutPurchaseTripIsFixed(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	holidayID := newID()
	orig := newPurchase(holidayID, newID(), 2)
	mustPut(t, s, orig, "setup")

	moved := *orig
	moved.TripID, moved.Quantity, moved.Versioned = newID(), 5, model.Versioned{Version: 1}
	err := s.Put(ctx, &moved, "caller", model.StockKindAttribute, model.StockTripAttribute)
	if !errors.Is(err, ErrFixedAttribute) || errors.Is(err, ErrVersionConflict) {
		t.Fatalf("Put() error = %v, want ErrFixedAttribute", err)
	}
	var fixed *FixedAttributeError
	if !errors.As(err, &fixed) || fixed.Attribute != model.StockTripAttribute {
		t.Errorf("error = %#v, want a *FixedAttributeError naming %s", err, model.StockTripAttribute)
	}

	// A manual change made a purchase names the kind, the first to differ.
	manual := newStockChange(holidayID, model.StockChangeAdd, 1, 0)
	mustPut(t, s, manual, "setup")
	asPurchase := *manual
	asPurchase.Kind, asPurchase.TripID, asPurchase.At, asPurchase.Versioned = model.StockChangePurchase, newID(), "", model.Versioned{Version: 1}
	err = s.Put(ctx, &asPurchase, "caller", model.StockKindAttribute, model.StockTripAttribute)
	if !errors.As(err, &fixed) || fixed.Attribute != model.StockKindAttribute {
		t.Errorf("manual to purchase: error = %v, want a *FixedAttributeError naming %s", err, model.StockKindAttribute)
	}

	var stored model.StockChange
	if err := s.Get(ctx, model.Key{PK: orig.PK, SK: orig.SK}, &stored); err != nil {
		t.Fatalf("Get() error = %v", err)
	}
	if stored.TripID != orig.TripID || stored.Quantity != 2 || stored.Version != 1 {
		t.Errorf("stored = %+v, want it unchanged", stored)
	}
}
