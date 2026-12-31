"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseBrowser";
import { requireUser } from "@/lib/requireUser";
import { formatRate } from "@/lib/utils";
import {
  addDays,
  fitsAvailability,
  isValidTimeZone,
  slotTimes,
  timeZoneLabel,
  wallClock,
  zonedTimeToInstant,
} from "@/lib/booking-time";

import { PageShell } from "@/components/app/page-shell";
import { PageHeader } from "@/components/app/page-header";
import { PageSection } from "@/components/app/page-section";
import { FeedbackAlert } from "@/components/app/feedback-alert";
import { EmptyState } from "@/components/app/empty-state";
import { LoadingState } from "@/components/app/loading-state";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Provider = {
  id: string;
  display_name: string;
  bio: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  services: string[] | null;
  hourly_rate: number | null;
  time_zone: string;
};

type PetSummary = {
  id: string;
  name: string;
  type: "dog" | "cat" | "other";
};

type ReviewRow = {
  id: string;
  booking_id: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
};

type ReviewBooking = {
  id: string;
  service_type: string | null;
  start_time: string;
};

type AvailabilitySlot = {
  id: string;
  weekday: number; // 0 (Sun) -> 6 (Sat)
  start_time: string; // "HH:MM:SS"
  end_time: string; // "HH:MM:SS"
  is_active: boolean;
};

type ExistingBooking = {
  id: string;
  start_time: string;
  end_time: string;
  status: "pending" | "confirmed" | "completed" | "cancelled";
};

type ServiceType = "walk" | "sitting" | "training" | "other";

const SERVICE_LABELS: Record<ServiceType, string> = {
  walk: "Walk",
  sitting: "Sitting",
  training: "Training",
  other: "Other",
};

const SLOT_MS = 30 * 60_000;

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function hmFromTimeString(t: string) {
  return t.slice(0, 5);
}

function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) {
  return aStart < bEnd && aEnd > bStart;
}

export default function ProviderDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const providerId = params?.id;

  const [userId, setUserId] = useState<string | null>(null);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [pets, setPets] = useState<PetSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [availability, setAvailability] = useState<AvailabilitySlot[]>([]);
  const [activeBookings, setActiveBookings] = useState<ExistingBooking[]>([]);

  // Booking form state
  const [selectedPetId, setSelectedPetId] = useState<string>("");
  const [serviceType, setServiceType] = useState<ServiceType | "">("");
  // "YYYY-MM-DDTHH:MM" on the provider's clock, not the visitor's.
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [notes, setNotes] = useState("");
  const [isBooking, setIsBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState<string | null>(null);

  // Reviews state
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [avgRating, setAvgRating] = useState<number | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);
  const [eligibleReviewBookings, setEligibleReviewBookings] = useState<ReviewBooking[]>([]);
  const [selectedReviewBookingId, setSelectedReviewBookingId] = useState("");
  const [reviewEligibilityError, setReviewEligibilityError] = useState<string | null>(null);

  useEffect(() => {
    const loadData = async () => {
      if (!providerId) return;

      setIsLoading(true);
      setLoadError(null);
      setEligibleReviewBookings([]);
      setSelectedReviewBookingId("");
      setReviewEligibilityError(null);
      setReviewError(null);
      setReviewSuccess(null);

      const user = await requireUser(() => router.replace("/auth/login"));

      if (!user) {
        setUserId(null);
        setIsLoading(false);
        return;
      }

      setUserId(user.id);

      const { data: providerData, error: providerError } = await supabase
        .from("provider_profiles")
        .select(
          "id, display_name, bio, city, state, country, services, hourly_rate, time_zone"
        )
        .eq("id", providerId)
        .single();

      if (providerError) {
        console.error("Error loading provider:", providerError);
        setLoadError("Failed to load provider.");
        setIsLoading(false);
        return;
      }

      const providerRow = providerData as Provider;
      if (!isValidTimeZone(providerRow.time_zone)) {
        console.error("Unusable provider time zone:", providerRow.time_zone);
        setLoadError("Failed to load provider.");
        setIsLoading(false);
        return;
      }
      setProvider(providerRow);
      setServiceType((providerRow.services?.[0] ?? "") as ServiceType | "");

      const { data: petsData, error: petsError } = await supabase
        .from("pets")
        .select("id, name, type")
        .order("created_at", { ascending: true });

      if (petsError) {
        console.error("Error loading pets:", petsError);
      } else {
        setPets((petsData || []) as PetSummary[]);
        if (petsData && petsData.length > 0) {
          setSelectedPetId(petsData[0].id);
        }
      }

      const { data: reviewsData, error: reviewsError } = await supabase
        .from("reviews")
        .select("id, booking_id, rating, comment, created_at")
        .eq("provider_profile_id", providerId)
        .order("created_at", { ascending: false });

      if (reviewsError) {
        console.error("Error loading reviews:", reviewsError);
      } else if (reviewsData) {
        const rows = reviewsData as ReviewRow[];
        setReviews(rows);
        if (rows.length > 0) {
          const sum = rows.reduce((acc, r) => acc + (r.rating ?? 0), 0);
          setAvgRating(sum / rows.length);
        } else {
          setAvgRating(null);
        }
      }

      const [completedResult, reviewedResult] = await Promise.all([
        supabase.from("bookings")
          .select("id, service_type, start_time")
          .eq("owner_id", user.id)
          .eq("provider_profile_id", providerId)
          .eq("status", "completed")
          .order("start_time", { ascending: false }),
        supabase.from("reviews")
          .select("booking_id")
          .eq("owner_id", user.id)
          .eq("provider_profile_id", providerId)
          .not("booking_id", "is", null),
      ]);

      if (completedResult.error || reviewedResult.error) {
        setReviewEligibilityError("Unable to load completed services. Refresh to try again.");
      } else {
        const reviewedIds = new Set((reviewedResult.data ?? []).map((r) => r.booking_id));
        const eligible = (completedResult.data ?? []).filter((b) => !reviewedIds.has(b.id));
        setEligibleReviewBookings(eligible);
        setSelectedReviewBookingId(eligible[0]?.id ?? "");
      }

      const { data: availData, error: availError } = await supabase
        .from("provider_availability")
        .select("id, weekday, start_time, end_time, is_active")
        .eq("provider_profile_id", providerId)
        .order("weekday", { ascending: true })
        .order("start_time", { ascending: true });

      if (availError) {
        console.error("Error loading availability:", availError);
      } else {
        setAvailability((availData || []) as AvailabilitySlot[]);
      }

      const { data: bookingData, error: bookingError2 } = await supabase
        .from("bookings")
        .select("id, start_time, end_time, status")
        .eq("provider_profile_id", providerId)
        .in("status", ["pending", "confirmed"]);

      if (bookingError2) {
        console.error("Error loading booking conflicts:", bookingError2);
      } else {
        setActiveBookings((bookingData || []) as ExistingBooking[]);
      }

      setIsLoading(false);
    };

    loadData();
  }, [providerId, router]);

  const formatLocation = (p: Provider) => {
    const parts = [p.city, p.state, p.country].filter(Boolean);
    return parts.join(", ");
  };

  const weeklySummary = useMemo(() => {
    const active = availability.filter((s) => s.is_active);
    const byDay = new Map<number, AvailabilitySlot[]>();
    for (const s of active) {
      const arr = byDay.get(s.weekday) ?? [];
      arr.push(s);
      byDay.set(s.weekday, arr);
    }
    for (const [k, arr] of byDay.entries()) {
      arr.sort((a, b) => a.start_time.localeCompare(b.start_time));
      byDay.set(k, arr);
    }
    return byDay;
  }, [availability]);

  const timeZone = provider?.time_zone ?? "UTC";
  const toInstant = (value: string) => {
    const [dateKey, time = ""] = value.split("T");
    return zonedTimeToInstant(dateKey, time, timeZone);
  };
  const pickedStart = toInstant(startTime);
  const pickedEnd = toInstant(endTime);

  const isBooked = (start: Date, end: Date) =>
    activeBookings.some((b) =>
      rangesOverlap(start, end, new Date(b.start_time), new Date(b.end_time))
    );

  // With only a start picked, a later time that day is a candidate end.
  // Any other click starts a new selection.
  const isEndCandidate = (t: Date) =>
    pickedStart !== null &&
    pickedEnd === null &&
    t > pickedStart &&
    wallClock(t, timeZone).dateKey === wallClock(pickedStart, timeZone).dateKey;

  const getDisabledReason = (t: Date): string | null => {
    if (t <= new Date()) return "Past time";
    const asEnd = isEndCandidate(t);
    const start = asEnd ? pickedStart! : t;
    const end = asEnd ? t : new Date(t.getTime() + SLOT_MS);
    if (!fitsAvailability(start, end, availability, timeZone)) {
      return "Outside provider hours";
    }
    return isBooked(start, end) ? "Already booked" : null;
  };

  const pickerDays = useMemo(() => {
    const now = new Date();
    const today = wallClock(now, timeZone).dateKey;
    return Array.from({ length: 7 }, (_, i) => {
      const dateKey = addDays(today, i);
      const [, month, day] = dateKey.split("-");
      const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
      return {
        dateKey,
        label: `${dayNames[weekday]} ${month}/${day}`,
        times: slotTimes(dateKey, availability, timeZone).filter((t) => t > now),
      };
    });
  }, [availability, timeZone]);

  const handleTimeBubbleClick = (time: Date) => {
    setBookingError(null);
    setBookingSuccess(null);

    const shown = wallClock(time, timeZone);
    const value = `${shown.dateKey}T${shown.time}`;
    if (isEndCandidate(time)) {
      setEndTime(value);
    } else {
      setStartTime(value);
      setEndTime("");
    }
  };

  const canSubmitBooking = Boolean(
    userId &&
      provider &&
      selectedPetId &&
      serviceType &&
      pickedStart &&
      pickedEnd &&
      pickedEnd > pickedStart
  );

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !provider) return;

    setBookingError(null);
    setBookingSuccess(null);

    if (!selectedPetId) {
      setBookingError("Please select a pet.");
      return;
    }
    if (!startTime || !endTime) {
      setBookingError("Please choose a start and end time.");
      return;
    }

    const start = pickedStart;
    const end = pickedEnd;

    if (!start || !end) {
      setBookingError("Invalid date/time format.");
      return;
    }
    if (end <= start) {
      setBookingError("End time must be after start time.");
      return;
    }

    setIsBooking(true);

    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;

    if (!accessToken) {
      setIsBooking(false);
      setBookingError("Session expired. Please log in again.");
      return;
    }

    try {
      const res = await fetch("/api/bookings/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessToken,
          providerProfileId: provider.id,
          petId: selectedPetId,
          serviceType,
          startISO: start.toISOString(),
          endISO: end.toISOString(),
          notes: notes || null,
        }),
      });

      const json = await res.json();

      if (!json.ok) {
        setBookingError(json.error || "Failed to create booking.");
        return;
      }

      setBookingSuccess("Booking request sent! The provider will review it.");
      setNotes("");
      setStartTime("");
      setEndTime("");

      setActiveBookings((prev) => [
        ...prev,
        {
          id: json.booking.id,
          start_time: json.booking.start_time,
          end_time: json.booking.end_time,
          status: json.booking.status,
        },
      ]);
    } catch (err) {
      console.error("Create booking error:", err);
      setBookingError("Failed to create booking. Please try again.");
    } finally {
      setIsBooking(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !provider || isSubmittingReview ||
        !eligibleReviewBookings.some((b) => b.id === selectedReviewBookingId)) return;

    setReviewError(null);
    setReviewSuccess(null);

    if (reviewRating < 1 || reviewRating > 5) {
      setReviewError("Rating must be between 1 and 5.");
      return;
    }

    setIsSubmittingReview(true);

    const removeReviewedBooking = () => {
      const remaining = eligibleReviewBookings.filter((b) => b.id !== selectedReviewBookingId);
      setEligibleReviewBookings(remaining);
      setSelectedReviewBookingId(remaining[0]?.id ?? "");
    };

    try {
      const { data, error } = await supabase
        .rpc("create_review_for_booking", {
          booking_id: selectedReviewBookingId,
          rating: reviewRating,
          comment: reviewComment,
        })
        .select("id, booking_id, rating, comment, created_at")
        .single();

      if (error) {
        console.error("Error submitting review:", error);
        if (error.code === "23505" || error.code === "42501") {
          removeReviewedBooking();
          setReviewError(error.code === "23505"
            ? "This service already has a review. Refresh to see the latest reviews."
            : "This service is no longer available to review. Refresh to check your session and completed services.");
        } else {
          setReviewError("Failed to submit review. Please try again.");
        }
        return;
      }

      const newReview = data as ReviewRow;
      const newReviews = [newReview, ...reviews];
      setReviews(newReviews);

      const sum = newReviews.reduce((acc, r) => acc + (r.rating ?? 0), 0);
      setAvgRating(sum / newReviews.length);

      setReviewRating(5);
      setReviewComment("");
      setReviewSuccess("Thank you for your review!");
      removeReviewedBooking();
    } catch {
      setReviewError("Failed to submit review. Please try again.");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  if (isLoading) {
    return (
      <PageShell>
        <PageHeader
          title="Provider details"
          description="Review services, availability, and feedback before requesting care."
        />
        <LoadingState label="Loading provider details">
          <p className="text-sm text-muted-foreground">Loading provider...</p>
        </LoadingState>
      </PageShell>
    );
  }

  if (!userId) {
    return (
      <PageShell>
        <PageHeader
          title="Provider details"
          description="Review services, availability, and feedback before requesting care."
        />
        <PageSection aria-label="Sign in required">
          <EmptyState
            variant="panel"
            title="Sign in to view provider details"
            description="You need to be logged in to view provider details and request a booking."
            primaryAction={
              <Button onClick={() => router.push("/auth/login")}>
                Go to Login
              </Button>
            }
          />
        </PageSection>
      </PageShell>
    );
  }

  if (!provider || loadError) {
    return (
      <PageShell>
        <PageHeader
          title="Provider details"
          description="Review services, availability, and feedback before requesting care."
        />
        <PageSection aria-label="Unable to load provider">
          <FeedbackAlert variant="error">
            {loadError ?? "Provider not found."}
          </FeedbackAlert>
        </PageSection>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title={provider.display_name}
        description={
          formatLocation(provider) ||
          "Review this provider’s services, availability, and feedback."
        }
      />

      {(provider.hourly_rate != null || avgRating != null) && (
        <PageSection title="Provider overview">
          <Card>
            <CardContent>
              <dl className="flex flex-wrap gap-x-8 gap-y-4">
                {provider.hourly_rate != null && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Hourly rate
                    </dt>
                    <dd className="mt-1 text-lg font-semibold text-foreground">
                      {formatRate(provider.hourly_rate)} per hour
                    </dd>
                  </div>
                )}
                {avgRating != null && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Rating
                    </dt>
                    <dd className="mt-1 text-lg font-semibold text-foreground">
                      ★ {avgRating.toFixed(1)}{" "}
                      <span className="text-sm font-normal text-muted-foreground">
                        ({reviews.length} review
                        {reviews.length === 1 ? "" : "s"})
                      </span>
                    </dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>
        </PageSection>
      )}

      <div className="grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(20rem,0.75fr)]">
        <div className="min-w-0 space-y-8">
          {provider.bio && (
            <PageSection title="About">
              <Card>
                <CardContent>
                  <p className="whitespace-pre-line text-sm leading-6 text-foreground">
                    {provider.bio}
                  </p>
                </CardContent>
              </Card>
            </PageSection>
          )}

          {provider.services && provider.services.length > 0 && (
            <PageSection title="Services">
              <Card>
                <CardContent>
                  <ul className="flex flex-wrap gap-2 text-sm">
                    {provider.services.map((service) => (
                      <li
                        key={service}
                        className="rounded-full bg-muted px-3 py-1.5 text-muted-foreground"
                      >
                        {service}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </PageSection>
          )}

          <PageSection
            title="Availability"
            description={`Availability windows currently offered each week, in ${timeZoneLabel(timeZone)}.`}
          >
            <Card>
              <CardContent>
                {weeklySummary.size === 0 ? (
                  <EmptyState
                    variant="compact"
                    title="No availability set"
                    description="This provider hasn’t set availability yet."
                  />
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {Array.from({ length: 7 }).map((_, day) => {
                      const slots = weeklySummary.get(day) ?? [];
                      return (
                        <div
                          key={day}
                          className="flex min-w-0 items-start justify-between gap-3 rounded-md border p-3"
                        >
                          <span className="text-sm font-medium text-foreground">
                            {dayNames[day]}
                          </span>
                          <span className="min-w-0 text-right text-sm text-muted-foreground">
                            {slots.length === 0
                              ? "—"
                              : slots
                                  .map(
                                    (s) =>
                                      `${hmFromTimeString(
                                        s.start_time
                                      )}–${hmFromTimeString(s.end_time)}`
                                  )
                                  .join(", ")}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </PageSection>

          <PageSection title="Reviews">
            {reviews.length === 0 ? (
              <EmptyState
                variant="panel"
                title="No reviews yet"
                description="Be the first to leave a review."
              />
            ) : (
              <ul className="max-h-96 space-y-3 overflow-y-auto pr-1">
                {reviews.map((r) => (
                  <li key={r.id}>
                    <Card className="gap-0 py-0">
                      <CardContent className="space-y-2 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <span
                            className="text-sm text-amber-700"
                            aria-label={`${r.rating} out of 5 stars`}
                          >
                            {"★".repeat(r.rating)} {"☆".repeat(5 - r.rating)}
                          </span>
                          <time
                            className="text-xs text-muted-foreground"
                            dateTime={r.created_at}
                          >
                            {new Date(r.created_at).toLocaleDateString()}
                          </time>
                        </div>
                        {r.comment && (
                          <p className="text-sm leading-6 text-foreground">
                            {r.comment}
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </PageSection>
        </div>

        <div className="min-w-0 space-y-8">
          <PageSection title="Request a booking">
            <Card>
              <CardContent className="space-y-6">
              {pets.length === 0 ? (
                  <EmptyState
                    variant="compact"
                    title="Add a pet before booking"
                    description="You need to add a pet before booking."
                    primaryAction={
                      <Button onClick={() => router.push("/pets")}>
                        Go to My Pets
                      </Button>
                    }
                  />
              ) : (
                <>
                    <fieldset className="rounded-lg border p-4">
                      <legend className="px-1 text-sm font-medium text-foreground">
                        Pick a time range (next 7 days)
                      </legend>
                      <p className="mb-3 text-xs text-muted-foreground">
                        Pick a start time, then pick an end time. All times are in
                        the provider’s time zone ({timeZoneLabel(timeZone)}).
                      </p>

                      <div className="max-h-80 space-y-4 overflow-y-auto pr-1">
                      {pickerDays.every((d) => d.times.length === 0) ? (
                          <EmptyState
                            variant="compact"
                            title="No available times"
                            description="No available times found in the next 7 days (based on provider availability)."
                          />
                      ) : (
                        pickerDays.map((d) => (
                          <div key={d.dateKey} className="space-y-2">
                              <p className="text-xs font-semibold text-foreground">
                                {d.label}
                              </p>

                            {d.times.length === 0 ? (
                                <p className="text-xs text-muted-foreground">
                                  No times
                                </p>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                {d.times.map((t) => {
                                  const isStart =
                                    t.getTime() === pickedStart?.getTime();
                                  const isEnd =
                                    t.getTime() === pickedEnd?.getTime();
                                  const inRange =
                                    pickedStart &&
                                    pickedEnd &&
                                    t > pickedStart &&
                                    t < pickedEnd;

                                  const label = wallClock(t, timeZone).time;

                                  const disabledReason = getDisabledReason(t);
                                  const disabled = Boolean(disabledReason);

                                  return (
                                    <Button
                                      key={`${d.dateKey}-${t.getTime()}`}
                                      type="button"
                                      size="sm"
                                      disabled={disabled}
                                      variant={isStart || isEnd ? "default" : "outline"}
                                      aria-pressed={isStart || isEnd}
                                      className={[
                                          "min-h-9 rounded-full px-3 text-xs",
                                          inRange
                                            ? "border-border bg-muted text-foreground"
                                            : "",
                                        disabled ? "opacity-50 cursor-not-allowed" : "",
                                      ].join(" ")}
                                      onClick={() => handleTimeBubbleClick(t)}
                                      title={disabledReason ?? "Click to pick start/end"}
                                    >
                                      {label}
                                    </Button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                      </div>
                    </fieldset>

                    <form className="space-y-4" onSubmit={handleCreateBooking}>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="booking-pet"
                            className="block text-xs font-medium text-foreground"
                          >
                            Pet
                          </label>
                      <select
                            id="booking-pet"
                            className="h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
                        value={selectedPetId}
                        onChange={(e) => setSelectedPetId(e.target.value)}
                      >
                        {pets.map((pet) => (
                          <option key={pet.id} value={pet.id}>
                            {pet.name} ({pet.type})
                          </option>
                        ))}
                      </select>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="booking-service"
                            className="block text-xs font-medium text-foreground"
                          >
                            Service type
                          </label>
                      <select
                            id="booking-service"
                            className="h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
                        value={serviceType}
                        onChange={(e) =>
                          setServiceType(e.target.value as ServiceType)
                        }
                      >
                        {((provider.services ?? []) as ServiceType[]).map((service) => (
                          <option key={service} value={service}>
                            {SERVICE_LABELS[service] ?? service}
                          </option>
                        ))}
                      </select>
                        </div>
                    </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="booking-start"
                            className="block text-xs font-medium text-foreground"
                          >
                            Start time
                          </label>
                      <Input
                            id="booking-start"
                        type="datetime-local"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        required
                      />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="booking-end"
                            className="block text-xs font-medium text-foreground"
                          >
                            End time
                          </label>
                      <Input
                            id="booking-end"
                        type="datetime-local"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        required
                      />
                        </div>
                    </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="booking-notes"
                          className="block text-xs font-medium text-foreground"
                        >
                          Notes (optional)
                        </label>
                      <textarea
                          id="booking-notes"
                          className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
                        rows={3}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Share any special instructions or details."
                      />
                    </div>

                      {bookingError && (
                        <FeedbackAlert variant="error">
                          {bookingError}
                        </FeedbackAlert>
                      )}
                      {bookingSuccess && (
                        <FeedbackAlert variant="success">
                          {bookingSuccess}
                        </FeedbackAlert>
                      )}

                    <Button
                      type="submit"
                      className="w-full rounded-full"
                      disabled={isBooking || !canSubmitBooking}
                      title={
                        canSubmitBooking
                          ? "Send booking request"
                          : "Select a pet and choose a valid start/end time"
                      }
                    >
                      {isBooking ? "Sending booking request..." : "Request booking"}
                    </Button>
                  </form>
                </>
              )}
              </CardContent>
            </Card>
          </PageSection>

          <PageSection title="Leave a review">
            <Card>
              <CardContent>
                <form className="space-y-4" onSubmit={handleSubmitReview}>
                  {reviewEligibilityError ? (
                    <FeedbackAlert variant="error">{reviewEligibilityError}</FeedbackAlert>
                  ) : eligibleReviewBookings.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Reviews can be left after a completed service, once per booking. You have no unreviewed completed services with this provider.
                    </p>
                  ) : eligibleReviewBookings.length > 1 ? (
                    <div className="space-y-1.5">
                      <label htmlFor="review-booking" className="block text-xs font-medium text-foreground">
                        Completed service
                      </label>
                      <select
                        id="review-booking"
                        className="h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
                        value={selectedReviewBookingId}
                        onChange={(e) => setSelectedReviewBookingId(e.target.value)}
                        disabled={isSubmittingReview}
                      >
                        {eligibleReviewBookings.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.service_type ?? "Service"} — {new Date(b.start_time).toLocaleString()}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="review-rating"
                      className="block text-xs font-medium text-foreground"
                    >
                      Rating
                    </label>
                    <select
                      id="review-rating"
                      className="h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
                      value={reviewRating}
                      onChange={(e) => setReviewRating(Number(e.target.value))}
                    >
                      <option value={5}>★★★★★ (5)</option>
                      <option value={4}>★★★★☆ (4)</option>
                      <option value={3}>★★★☆☆ (3)</option>
                      <option value={2}>★★☆☆☆ (2)</option>
                      <option value={1}>★☆☆☆☆ (1)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="review-comment"
                      className="block text-xs font-medium text-foreground"
                    >
                      Comment (optional)
                    </label>
                    <textarea
                      id="review-comment"
                      className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
                      rows={3}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share your experience with this provider."
                    />
                  </div>

                  {reviewError && (
                    <FeedbackAlert variant="error">{reviewError}</FeedbackAlert>
                  )}
                  {reviewSuccess && (
                    <FeedbackAlert variant="success">
                      {reviewSuccess}
                    </FeedbackAlert>
                  )}

                  <Button type="submit" className="w-full rounded-full" disabled={isSubmittingReview || !selectedReviewBookingId || !!reviewEligibilityError}>
                    {isSubmittingReview ? "Submitting..." : "Submit review"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </PageSection>
        </div>
      </div>
    </PageShell>
  );
}
