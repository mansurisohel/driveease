import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { carService } from '../services/cars';
import { getErrorMessage } from '../services/api';

const CarContext = createContext();

export const CarProvider = ({ children }) => {
  const [cars, setCars] = useState([]);
  const [carsLoading, setCarsLoading] = useState(true);
  const [carsError, setCarsError] = useState('');
  const [filters, setFilters] = useState({
    location: '', category: '', minPrice: 0, maxPrice: 100000, sortBy: 'default', search: '',
  });

  const refreshCars = useCallback(async () => {
    try {
      const res = await carService.list();
      setCars(res.data.cars);
      setCarsError('');
    } catch (e) { setCarsError(getErrorMessage(e, 'Could not load cars.')); }
    finally { setCarsLoading(false); }
  }, []);
  useEffect(() => { refreshCars(); }, [refreshCars]);

  const upsert = (car) => setCars((prev) => (prev.some((c) => c.id === car.id) ? prev.map((c) => (c.id === car.id ? car : c)) : [car, ...prev]));

  /* Owner/admin actions. addCar/updateCar throw so forms can keep their state on failure. */
  const addCar = async (data, file) => {
    const res = await carService.create(data, file);
    upsert(res.data.car);
    return res.data.car;
  };
  const updateCar = async (id, data, file) => {
    const res = await carService.update(id, data, file);
    upsert(res.data.car);
    return res.data.car;
  };
  const deleteCar = async (id) => {
    try { await carService.remove(id); setCars((p) => p.filter((c) => c.id !== id)); toast.success('Car deleted.'); return true; }
    catch (e) { toast.error(getErrorMessage(e)); return false; }
  };
  const toggleAvailability = async (id) => {
    try { const res = await carService.toggleAvailability(id); upsert(res.data.car); return true; }
    catch (e) { toast.error(getErrorMessage(e)); return false; }
  };

  const getFilteredCars = () => {
    let result = [...cars];
    if (filters.search) {
      const q = filters.search.toLowerCase();
      result = result.filter((c) => `${c.brand} ${c.model} ${c.category} ${c.location} ${c.fuelType} ${c.transmission}`.toLowerCase().includes(q));
    }
    if (filters.location) result = result.filter((c) => c.location?.toLowerCase().includes(filters.location.toLowerCase()));
    if (filters.category) result = result.filter((c) => c.category?.toLowerCase() === filters.category.toLowerCase());
    result = result.filter((c) => c.pricePerDay >= filters.minPrice && c.pricePerDay <= filters.maxPrice);

    if (filters.sortBy === 'price-asc') result.sort((a, b) => a.pricePerDay - b.pricePerDay);
    if (filters.sortBy === 'price-desc') result.sort((a, b) => b.pricePerDay - a.pricePerDay);
    if (filters.sortBy === 'rating') result.sort((a, b) => b.rating - a.rating);
    if (filters.sortBy === 'default') {
      result.sort((a, b) => (a.availability === b.availability ? 0 : a.availability ? -1 : 1));
    }
    return result;
  };

  const getCarById = (id) => cars.find((c) => c.id === id);
  const categories = [...new Set(cars.map((c) => c.category))].sort();

  return (
    <CarContext.Provider value={{
      cars, carsLoading, carsError, refreshCars, filters, setFilters,
      addCar, deleteCar, toggleAvailability, updateCar,
      getFilteredCars, getCarById, categories,
    }}>
      {children}
    </CarContext.Provider>
  );
};

export const useCars = () => {
  const ctx = useContext(CarContext);
  if (!ctx) throw new Error('useCars must be used within CarProvider');
  return ctx;
};
