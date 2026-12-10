import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';

const prisma = new PrismaClient();

const DEFAULT_AMENITIES = [
  { name: 'Free Wi-Fi', slug: 'wifi', category: 'GENERAL', icon: 'wifi' },
  { name: 'Swimming Pool', slug: 'pool', category: 'WELLNESS', icon: 'waves' },
  { name: 'Free Parking', slug: 'parking', category: 'GENERAL', icon: 'car' },
  { name: 'Spa & Wellness', slug: 'spa', category: 'WELLNESS', icon: 'sparkles' },
  { name: 'Fitness Center', slug: 'gym', category: 'WELLNESS', icon: 'dumbbell' },
  { name: 'Restaurant', slug: 'restaurant', category: 'DINING', icon: 'utensils' },
  { name: 'Airport Shuttle', slug: 'shuttle', category: 'GENERAL', icon: 'plane' },
  { name: 'Conference Room', slug: 'conference', category: 'BUSINESS', icon: 'briefcase' }
];

async function upsertHotelWithAmenities({ managerId, amenityIds, ...hotelData }) {
  const existing = await prisma.hotel.findUnique({ where: { slug: hotelData.slug } });
  if (existing) return existing;

  return prisma.hotel.create({
    data: {
      ...hotelData,
      managerId,
      amenities: {
        create: amenityIds.map((amenityId) => ({ amenityId }))
      }
    }
  });
}

async function main() {
  const amenityBySlug = {};
  for (const amenity of DEFAULT_AMENITIES) {
    const saved = await prisma.amenity.upsert({
      where: { slug: amenity.slug },
      update: { name: amenity.name, category: amenity.category, icon: amenity.icon },
      create: amenity
    });
    amenityBySlug[amenity.slug] = saved.id;
  }

  const demoPasswordHash = await argon2.hash('StayEase!2026', {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1
  });

  const admin = await prisma.user.upsert({
    where: { email: 'admin@stayease.local' },
    update: {},
    create: {
      email: 'admin@stayease.local',
      passwordHash: demoPasswordHash,
      fullName: 'StayEase Platform Admin',
      role: 'ADMIN'
    }
  });

  const manager = await prisma.user.upsert({
    where: { email: 'manager@stayease.local' },
    update: {},
    create: {
      email: 'manager@stayease.local',
      passwordHash: demoPasswordHash,
      fullName: 'Rohan Mehta',
      phone: '+919800000001',
      role: 'HOTEL_MANAGER'
    }
  });

  await prisma.user.upsert({
    where: { email: 'customer@stayease.local' },
    update: {},
    create: {
      email: 'customer@stayease.local',
      passwordHash: demoPasswordHash,
      fullName: 'Ananya Sharma',
      phone: '+919800000002',
      role: 'CUSTOMER'
    }
  });

  const hotelsData = [
    {
      slug: 'grand-marina-bay-goa',
      name: 'Grand Marina Bay',
      description: 'Beachfront luxury resort with panoramic sea views, infinity pool, and coastal dining.',
      addressLine: '14 Miramar Beach Road',
      city: 'Goa',
      state: 'Goa',
      country: 'India',
      postalCode: '403001',
      starRating: 5,
      avgRating: '4.80',
      reviewCount: 24,
      status: 'ACTIVE',
      images: [],
      amenitySlugs: ['wifi', 'pool', 'spa', 'restaurant'],
      rooms: [
        {
          name: 'Deluxe King',
          description: 'Spacious king room with private balcony and ocean breeze.',
          maxGuests: 2,
          totalRooms: 5,
          basePrice: '150.00',
          bedType: '1 King Bed',
          sizeSqm: 38,
          amenities: ['Air Conditioning', 'Free Wi-Fi', 'Balcony', 'Smart TV']
        },
        {
          name: 'Family Ocean Suite',
          description: 'Two-bedroom oceanfront suite ideal for families and groups.',
          maxGuests: 4,
          totalRooms: 3,
          basePrice: '260.00',
          bedType: '1 King + 2 Twin Beds',
          sizeSqm: 64,
          amenities: ['Air Conditioning', 'Free Wi-Fi', 'Kitchenette', 'Sea View']
        }
      ]
    },
    {
      slug: 'urban-crest-suites-bengaluru',
      name: 'Urban Crest Business Suites',
      description: 'Modern corporate & tech-corridor hotel featuring high-speed fiber, gym, and conference halls.',
      addressLine: '88 Outer Ring Road, Bellandur',
      city: 'Bengaluru',
      state: 'Karnataka',
      country: 'India',
      postalCode: '560103',
      starRating: 4,
      avgRating: '4.50',
      reviewCount: 18,
      status: 'ACTIVE',
      images: [],
      amenitySlugs: ['wifi', 'parking', 'gym', 'conference', 'restaurant'],
      rooms: [
        {
          name: 'Executive Studio',
          description: 'Ergonomic work desk, blackout drapes, and espresso bar.',
          maxGuests: 2,
          totalRooms: 8,
          basePrice: '110.00',
          bedType: '1 Queen Bed',
          sizeSqm: 32,
          amenities: ['Workspace', 'High-Speed Wi-Fi', 'Coffee Maker', 'Smart TV']
        },
        {
          name: 'Premier Corner Suite',
          description: 'Separate lounge area with panoramic skyline views.',
          maxGuests: 3,
          totalRooms: 4,
          basePrice: '190.00',
          bedType: '1 King Bed',
          sizeSqm: 50,
          amenities: ['Lounge', 'High-Speed Wi-Fi', 'Bathtub', 'Airport Transfer']
        }
      ]
    },
    {
      slug: 'pinewood-alpine-retreat-manali',
      name: 'Pinewood Alpine Retreat',
      description: 'Cozy Himalayan cedar lodge surrounded by pine valleys, heated spa, and mountain trails.',
      addressLine: '7 Hadimba Temple Road',
      city: 'Manali',
      state: 'Himachal Pradesh',
      country: 'India',
      postalCode: '175131',
      starRating: 4,
      avgRating: '4.65',
      reviewCount: 12,
      status: 'ACTIVE',
      images: [],
      amenitySlugs: ['wifi', 'parking', 'spa', 'restaurant', 'shuttle'],
      rooms: [
        {
          name: 'Valley View Attic',
          description: 'Warm timber interiors with fireplace and snow-peak vistas.',
          maxGuests: 2,
          totalRooms: 6,
          basePrice: '95.00',
          bedType: '1 Queen Bed',
          sizeSqm: 30,
          amenities: ['Room Heater', 'Fireplace', 'Free Wi-Fi', 'Mountain View']
        }
      ]
    }
  ];

  for (const h of hotelsData) {
    const hotel = await upsertHotelWithAmenities({
      managerId: manager.id,
      amenityIds: h.amenitySlugs.map((s) => amenityBySlug[s]).filter(Boolean),
      name: h.name,
      slug: h.slug,
      description: h.description,
      addressLine: h.addressLine,
      city: h.city,
      state: h.state,
      country: h.country,
      postalCode: h.postalCode,
      starRating: h.starRating,
      avgRating: h.avgRating,
      reviewCount: h.reviewCount,
      status: h.status,
      images: h.images
    });

    for (const room of h.rooms) {
      await prisma.roomType.upsert({
        where: { hotelId_name: { hotelId: hotel.id, name: room.name } },
        update: {},
        create: {
          hotelId: hotel.id,
          ...room
        }
      });
    }
  }

  console.log(`Seed complete. Admin: ${admin.email}, Hotels seeded: ${hotelsData.length}`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
