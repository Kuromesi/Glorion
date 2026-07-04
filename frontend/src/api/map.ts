import client from './client'
import type { ApiResponse } from '../types/api'

export interface PlaceResult {
  name: string
  address: string
  poi_id: string
  longitude: number
  latitude: number
  city: string
  type_name: string
}

export interface PoiDetail {
  name: string
  address: string
  poi_id: string
  longitude: number
  latitude: number
  city: string
  type_name: string
  tel: string | null
  rating: number | null
  cost: number | null
  open_time: string | null
  photos: string[]
}

export interface GeocodeResult {
  formatted_address: string
  longitude: number
  latitude: number
  city: string
  district: string
}

export interface ReverseGeocodeResult {
  formatted_address: string
  city: string
  district: string
  street: string
}

export const mapApi = {
  searchPlaces: (keyword: string, city = '') =>
    client.get<ApiResponse<PlaceResult[]>>('/map/places/search', {
      params: { keyword, city },
    }),
  geocode: (address: string) =>
    client.get<ApiResponse<GeocodeResult[]>>('/map/geocode', {
      params: { address },
    }),
  reverseGeocode: (longitude: number, latitude: number) =>
    client.get<ApiResponse<ReverseGeocodeResult>>('/map/reverse-geocode', {
      params: { longitude, latitude },
    }),
  poiDetail: (poiId: string) =>
    client.get<ApiResponse<PoiDetail>>(`/map/poi/${encodeURIComponent(poiId)}`),
}
