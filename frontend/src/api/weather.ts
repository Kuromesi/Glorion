import client from './client'
import type { ApiResponse } from '../types/api'

export interface CurrentWeather {
  temp: number
  feels_like: number
  humidity: number
  wind_speed: number
  condition: string
  icon: string
  uv_index: number
}

export interface DayForecast {
  date: string
  day_name: string
  temp_high: number
  temp_low: number
  condition: string
  icon: string
  precipitation: number
}

export interface WeatherData {
  current: CurrentWeather
  forecast: DayForecast[]
}

export const weatherApi = {
  getWeather: (lat: number, lng: number) =>
    client.get<ApiResponse<WeatherData>>('/weather', {
      params: { lat, lng },
    }),
}
