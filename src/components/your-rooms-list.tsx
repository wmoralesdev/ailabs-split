import { RoomListRow, RoomListSection, RoomRowTime } from "@/components/room-list"
import { formatRecentTripOpened } from "@/lib/recent-trips"
import type { OwnedRoomDto } from "@/server/rooms"

export function YourRoomsList({
  rooms,
  onChanged,
}: {
  rooms: OwnedRoomDto[]
  onChanged?: () => void
}) {
  if (rooms.length === 0) return null

  return (
    <RoomListSection title="Yours" label="Your bills and trips">
      {(editing) =>
        rooms.map((room) => (
          <RoomListRow
            key={room.code}
            code={room.code}
            name={room.name}
            kind={room.kind}
            owned={room.owned}
            editing={editing}
            onChanged={onChanged}
            meta={
              <RoomRowTime>
                {formatRecentTripOpened(new Date(room.createdAt).getTime())}
              </RoomRowTime>
            }
          />
        ))
      }
    </RoomListSection>
  )
}
