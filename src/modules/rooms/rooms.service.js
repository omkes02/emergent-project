import { AppError } from '../../utils/AppError.js';
import { formatIsoDateOnly } from '../../utils/dates.js';
import { centsToDecimalString, toCents } from '../../utils/money.js';
import { assertHotelAccess } from '../availability/availability.helper.js';
import { roomsRepository } from './rooms.repository.js';

function formatRoomType(rt) {
  return {
    id: rt.id,
    hotelId: rt.hotelId,
    name: rt.name,
    description: rt.description,
    maxGuests: rt.maxGuests,
    totalRooms: rt.totalRooms,
    basePrice: rt.basePrice.toString(),
    bedType: rt.bedType,
    sizeSqm: rt.sizeSqm,
    amenities: rt.amenities,
    images: rt.images,
    isActive: rt.isActive,
    createdAt: rt.createdAt,
    updatedAt: rt.updatedAt
  };
}

export const roomsService = {
  async listByHotel(hotelId, actor = null) {
    const hotel = await roomsRepository.findHotelById(hotelId);
    if (!hotel) {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }

    const canViewNonActive =
      actor && (actor.role === 'ADMIN' || (actor.role === 'HOTEL_MANAGER' && hotel.managerId === actor.id));
    if (hotel.status !== 'ACTIVE' && !canViewNonActive) {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }

    const rooms = await roomsRepository.listActiveByHotel(hotelId);
    return rooms.map(formatRoomType);
  },

  async createRoomType(hotelId, actor, dto) {
    const hotel = await roomsRepository.findHotelById(hotelId);
    if (!hotel) {
      throw new AppError(404, 'HOTEL_NOT_FOUND', 'Hotel not found.');
    }
    assertHotelAccess(hotel, actor);

    const dup = await roomsRepository.findDuplicateName(hotelId, dto.name);
    if (dup) {
      throw new AppError(409, 'DUPLICATE_ROOM_TYPE_NAME', `Room type "${dto.name}" already exists in this hotel.`);
    }

    const created = await roomsRepository.create({
      hotelId,
      name: dto.name,
      description: dto.description,
      maxGuests: dto.maxGuests,
      totalRooms: dto.totalRooms,
      basePrice: centsToDecimalString(toCents(dto.basePrice)),
      bedType: dto.bedType ?? null,
      sizeSqm: dto.sizeSqm ?? null,
      amenities: dto.amenities,
      images: dto.images
    });

    return formatRoomType(created);
  },

  async updateRoomType(roomTypeId, actor, dto) {
    const existing = await roomsRepository.findByIdWithHotel(roomTypeId);
    if (!existing) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Room type not found.');
    }
    assertHotelAccess(existing.hotel, actor);

    if (dto.name && dto.name.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await roomsRepository.findDuplicateName(existing.hotelId, dto.name, roomTypeId);
      if (dup) {
        throw new AppError(409, 'DUPLICATE_ROOM_TYPE_NAME', `Room type "${dto.name}" already exists in this hotel.`);
      }
    }

    const payload = { ...dto };
    if (dto.basePrice !== undefined) {
      payload.basePrice = centsToDecimalString(toCents(dto.basePrice));
    }

    const result = await roomsRepository.updateWithInventoryCheck(
      roomTypeId,
      existing.totalRooms,
      payload
    );

    if (result.conflict) {
      throw new AppError(
        409,
        'INVENTORY_BELOW_RESERVED',
        `Cannot reduce totalRooms below ${result.conflict.reservedRooms} already reserved on ${formatIsoDateOnly(result.conflict.date)}.`
      );
    }

    return formatRoomType(result.updated);
  },

  async toggleRoomStatus(roomTypeId, actor, isActive) {
    const existing = await roomsRepository.findByIdWithHotel(roomTypeId);
    if (!existing) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Room type not found.');
    }
    assertHotelAccess(existing.hotel, actor);

    const updated = await roomsRepository.updateStatus(roomTypeId, isActive);
    return formatRoomType(updated);
  }
};
