"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { supabase } from "@/lib/supabaseBrowser";
import { requireUser } from "@/lib/requireUser";

import { PageShell } from "@/components/app/page-shell";
import { PageHeader } from "@/components/app/page-header";
import { PageSection } from "@/components/app/page-section";
import {
  StatusBadge,
  type StatusBadgeTone,
} from "@/components/app/status-badge";
import { FeedbackAlert } from "@/components/app/feedback-alert";
import { EmptyState } from "@/components/app/empty-state";
import { LoadingState } from "@/components/app/loading-state";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled";

type BookingRow = {
  id: string;
  service_type: "walk" | "sitting" | "training" | "other";
  status: BookingStatus;
  start_time: string;
  end_time: string;
  notes: string | null;
  pet: { name: string; type: string | null } | null;
  owner: { full_name: string | null } | null;
};

const MotionButton = motion(Button);

export default function ProviderBookingsPage() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [hasProviderProfile, setHasProviderProfile] = useState<boolean | null>(
    null
  );
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    const loadBookings = async () => {
      setIsLoading(true);
      setErrorMsg(null);

      try {
        const user = await requireUser(() => router.replace("/auth/login"));
        if (!user) {
          setUserId(null);
          return;
        }

        setUserId(user.id);

        const { data: providerProfile, error: providerError } = await supabase
          .from("provider_profiles")
          .select("id")
          .eq("user_id", user.id)
          .maybeSingle();

        if (providerError && providerError.code !== "PGRST116") {
          throw providerError;
        }

        if (!providerProfile) {
          setHasProviderProfile(false);
          return;
        }

        setHasProviderProfile(true);

        const { data, error } = await supabase
          .from("bookings")
          .select(
            `
            id,
            service_type,
            status,
            start_time,
            end_time,
            notes
          `
          )
          .eq("provider_profile_id", providerProfile.id)
          .order("start_time", { ascending: false });

        if (error) throw error;

        const rows = data || [];
        const booking_ids = rows.map((booking) => booking.id);
        const [
          { data: identities, error: identityError },
          { data: petRows, error: petError },
        ] = await Promise.all([
          supabase.rpc("get_provider_booking_owner_identity", { booking_ids }),
          supabase.rpc("get_provider_booking_pets", { booking_ids }),
        ]);
        if (identityError) throw identityError;
        if (petError) throw petError;
        const pets = new Map((petRows || []).map((pet) => [pet.booking_id, pet]));
        const owners = new Map(
          (identities || []).map((identity) => [identity.booking_id, identity])
        );
        setBookings(rows.map((booking) => ({
          ...booking,
          pet: pets.get(booking.id) ?? null,
          owner: owners.get(booking.id) ?? null,
        })) as BookingRow[]);
      } catch (err) {
        console.error("Error loading provider bookings:", err);
        setErrorMsg("Failed to load bookings.");
      } finally {
        setIsLoading(false);
      }
    };

    loadBookings();
  }, [router]);

  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  };

  const formatStatus = (status: BookingStatus) => {
    switch (status) {
      case "pending":
        return "Pending";
      case "confirmed":
        return "Confirmed";
      case "completed":
        return "Completed";
      case "cancelled":
        return "Cancelled";
      default:
        return status;
    }
  };

  const getStatusTone = (status: BookingStatus): StatusBadgeTone => {
    switch (status) {
      case "pending":
        return "warning";
      case "confirmed":
        return "info";
      case "completed":
        return "success";
      case "cancelled":
        return "destructive";
      default:
        return "neutral";
    }
  };

  const handleUpdateStatus = async (
    bookingId: string,
    status: BookingStatus
  ) => {
    setUpdatingId(bookingId);
    setErrorMsg(null);

    try {
      const current = bookings.find((b) => b.id === bookingId);
      if (!current) throw new Error("Booking not found.");
      const { error } = await supabase.rpc("transition_provider_booking", {
        booking_id: bookingId,
        expected_status: current.status,
        next_status: status,
      });

      if (error) throw error;

      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status } : b))
      );
    } catch (err) {
      console.error("Error updating booking status:", err);
      setErrorMsg("Failed to update booking status.");
    } finally {
      setUpdatingId(null);
    }
  };

  if (isLoading) {
    return (
      <PageShell>
        <PageHeader
          title="Provider bookings"
          description="Review and manage bookings for your services."
        />
        <PageSection title="Bookings for your services">
          <LoadingState label="Loading provider bookings">
            <p className="text-sm text-muted-foreground">Loading bookings...</p>
          </LoadingState>
        </PageSection>
      </PageShell>
    );
  }

  if (!userId) {
    return (
      <PageShell>
        <PageHeader
          title="Provider bookings"
          description="Review and manage bookings for your services."
        />
        <PageSection aria-label="Sign in required">
          <EmptyState
            variant="panel"
            title="Sign in to view provider bookings"
            description="You need to be logged in as a provider to view bookings."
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

  if (hasProviderProfile === false) {
    return (
      <PageShell>
        <PageHeader
          title="Provider bookings"
          description="Review and manage bookings for your services."
        />
        <PageSection aria-label="Provider profile required">
          <EmptyState
            variant="panel"
            title="Create your provider profile"
            description="You don’t have a provider profile yet."
            primaryAction={
              <Button onClick={() => router.push("/provider/profile")}>
                Create provider profile
              </Button>
            }
          />
        </PageSection>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title="Provider bookings"
        description="Review and manage bookings for your services."
      />
      <PageSection
        title="Bookings for your services"
        contentClassName="space-y-4"
      >
        {errorMsg && <FeedbackAlert variant="error">{errorMsg}</FeedbackAlert>}

        {bookings.length === 0 ? (
          <EmptyState
            variant="panel"
            title="No bookings yet"
            description="New client bookings will appear here."
            primaryAction={
              <Button onClick={() => router.push("/provider/availability")}>
                Manage availability
              </Button>
            }
          />
        ) : (
          <Card>
            <CardContent className="space-y-4">
              <motion.ul
                className="space-y-3"
                initial="hidden"
                animate="show"
                variants={{
                  hidden: { opacity: 0 },
                  show: {
                    opacity: 1,
                    transition: { staggerChildren: 0.05 },
                  },
                }}
              >
                {bookings.map((b) => {
                  const petInfo = b.pet;
                  const ownerInfo = b.owner;

                  return (
                    <motion.li
                      key={b.id}
                      variants={{
                        hidden: { opacity: 0, y: 8 },
                        show: { opacity: 1, y: 0 },
                      }}
                      className="border rounded-md px-3 py-2 text-sm flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="font-medium">
                          {petInfo
                            ? `${petInfo.name} (${petInfo.type})`
                            : "Pet not found"}
                        </div>
                        <StatusBadge tone={getStatusTone(b.status)}>
                          {formatStatus(b.status)}
                        </StatusBadge>
                      </div>

                      <div className="text-xs text-gray-600">
                        Owner: {ownerInfo?.full_name || "Unknown owner"}
                      </div>

                      <div className="text-xs text-gray-600">
                        {b.service_type} • {formatDateTime(b.start_time)} –{" "}
                        {formatDateTime(b.end_time)}
                      </div>

                      {b.notes && (
                        <div className="text-xs text-gray-500">
                          Notes: {b.notes}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 mt-1">
                        {b.status === "pending" && (
                          <>
                            <MotionButton
                              type="button"
                              size="sm"
                              className="text-xs h-7 px-2"
                              disabled={updatingId === b.id}
                              onClick={() =>
                                handleUpdateStatus(b.id, "confirmed")
                              }
                              whileHover={{ scale: 1.03 }}
                              whileTap={{ scale: 0.96 }}
                            >
                              {updatingId === b.id
                                ? "Updating..."
                                : "Confirm"}
                            </MotionButton>
                            <MotionButton
                              type="button"
                              size="sm"
                              variant="outline"
                              className="text-xs h-7 px-2"
                              disabled={updatingId === b.id}
                              onClick={() =>
                                handleUpdateStatus(b.id, "cancelled")
                              }
                              whileHover={{ scale: 1.03 }}
                              whileTap={{ scale: 0.96 }}
                            >
                              Cancel
                            </MotionButton>
                          </>
                        )}

                        {b.status === "confirmed" && (
                          <>
                            <MotionButton
                              type="button"
                              size="sm"
                              className="text-xs h-7 px-2"
                              disabled={updatingId === b.id}
                              onClick={() =>
                                handleUpdateStatus(b.id, "completed")
                              }
                              whileHover={{ scale: 1.03 }}
                              whileTap={{ scale: 0.96 }}
                            >
                              {updatingId === b.id
                                ? "Updating..."
                                : "Mark completed"}
                            </MotionButton>
                            <MotionButton
                              type="button"
                              size="sm"
                              variant="outline"
                              className="text-xs h-7 px-2"
                              disabled={updatingId === b.id}
                              onClick={() =>
                                handleUpdateStatus(b.id, "cancelled")
                              }
                              whileHover={{ scale: 1.03 }}
                              whileTap={{ scale: 0.96 }}
                            >
                              Cancel
                            </MotionButton>
                          </>
                        )}

                        {(b.status === "completed" ||
                          b.status === "cancelled") && (
                          <span className="text-xs text-gray-500">
                            No further actions
                          </span>
                        )}
                      </div>
                    </motion.li>
                  );
                })}
              </motion.ul>
            </CardContent>
          </Card>
        )}
      </PageSection>
    </PageShell>
  );
}
