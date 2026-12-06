(()=>{
  'use strict';

  const dataFolder=new URL('../data/',document.currentScript.src);
  let data=null;
  let pending=null;

  async function load(){
    if(data)return api;
    if(pending)return pending;
    pending=Promise.all([
      fetch(new URL('restaurants.json',dataFolder),{cache:'no-cache'}),
      fetch(new URL('locations.json',dataFolder),{cache:'no-cache'}),
      fetch(new URL('food-categories.json',dataFolder),{cache:'no-cache'})
    ]).then(async responses=>{
      const failed=responses.find(response=>!response.ok);
      if(failed)throw new Error(`Could not load DineMatch data (${failed.status} ${failed.url})`);
      const [restaurants,locations,categories]=await Promise.all(responses.map(response=>response.json()));
      validateData(restaurants,locations,categories);
      data={restaurants,locations,categories};
      return api;
    }).catch(error=>{
      pending=null;
      throw error;
    });
    return pending;
  }

  function validateData(restaurants,locations,categories){
    if(!Array.isArray(restaurants)||!Array.isArray(locations)||!Array.isArray(categories)){
      throw new Error('DineMatch data files have an invalid format.');
    }
    const categoryIds=new Set();
    for(const category of categories){
      if(!category.id||categoryIds.has(category.id))throw new Error(`Food category ID is missing or duplicated: ${category.id||'(empty)'}`);
      categoryIds.add(category.id);
    }
    const locationIndex=new Map();
    for(const location of locations){
      if(!location.id||locationIndex.has(location.id)||!Array.isArray(location.neighborhoods)){
        throw new Error(`Location data is invalid: ${location.id||'(empty)'}`);
      }
      const neighbourhoods=new Map();
      for(const neighbourhood of location.neighborhoods){
        if(!neighbourhood.id||neighbourhoods.has(neighbourhood.id)){
          throw new Error(`Neighborhood ID is missing or duplicated in ${location.id}`);
        }
        neighbourhoods.set(neighbourhood.id,neighbourhood.name);
      }
      locationIndex.set(location.id,neighbourhoods);
    }
    const ids=new Set(),names=new Set(),mealIds=new Set();
    for(const restaurant of restaurants){
      if(!restaurant.id||ids.has(restaurant.id))throw new Error(`Restaurant ID is missing or duplicated: ${restaurant.id||'(empty)'}`);
      ids.add(restaurant.id);
      if(!['verified','unverified','synthetic'].includes(restaurant.dataStatus)||
        !restaurant.dataStatusLabel){
        throw new Error(`Restaurant data status is missing or invalid: ${restaurant.id}`);
      }
      const area=restaurant.location&&locationIndex.get(restaurant.location.cityId);
      if(!restaurant.name||!area||area.get(restaurant.location.neighbourhoodId)!==restaurant.location.neighbourhood){
        throw new Error(`Restaurant location is invalid: ${restaurant.id}`);
      }
      const nameKey=[restaurant.location.cityId,restaurant.location.neighbourhoodId,restaurant.name.toLocaleLowerCase()].join('|');
      if(names.has(nameKey))throw new Error(`Duplicate restaurant name in location: ${restaurant.name}`);
      names.add(nameKey);
      if(!Array.isArray(restaurant.menu)||!Array.isArray(restaurant.categories)||
        restaurant.categories.some(categoryId=>!categoryIds.has(categoryId))){
        throw new Error(`Restaurant menu or categories are invalid: ${restaurant.id}`);
      }
      if(restaurant.coordinates!==null&&(!restaurant.coordinates||!Number.isFinite(restaurant.coordinates.lat)||
        !Number.isFinite(restaurant.coordinates.lon)||Math.abs(restaurant.coordinates.lat)>90||Math.abs(restaurant.coordinates.lon)>180)){
        throw new Error(`Restaurant coordinates are invalid: ${restaurant.id}`);
      }
      if(restaurant.dataStatus==='synthetic'&&restaurant.coordinates!==null){
        throw new Error(`Synthetic restaurant coordinates must not be used as map pins: ${restaurant.id}`);
      }
      for(const meal of restaurant.menu){
        const categoryIsUnverified=meal.categoryId===null&&meal.categoryStatus==='requires-verification';
        if(!meal.id||mealIds.has(meal.id)||!meal.name||meal.restaurantId!==restaurant.restaurantId||
          (!categoryIsUnverified&&!categoryIds.has(meal.categoryId))||
          (meal.categoryId&&!restaurant.categories.includes(meal.categoryId))||
          (meal.price!==null&&(typeof meal.price!=='number'||!Number.isFinite(meal.price)||meal.price<0))||
          (meal.price===null&&meal.priceStatus!=='requires-verification')){
          throw new Error(`Invalid menu item in restaurant: ${restaurant.id}`);
        }
        mealIds.add(meal.id);
      }
    }
  }

  function requireData(){
    if(!data)throw new Error('DineMatch data has not been loaded yet.');
    return data;
  }

  function refresh(){
    data=null;
    pending=null;
    return load();
  }

  const api={
    load,
    refresh,
    getAllRestaurants:()=>requireData().restaurants.slice(),
    getRestaurantsByLocation:(cityId,neighbourhood)=>requireData().restaurants.filter(restaurant=>
      restaurant.location.cityId===cityId&&(!neighbourhood||restaurant.location.neighbourhood===neighbourhood)),
    getRestaurantsByCategory:categoryId=>requireData().restaurants.filter(restaurant=>
      restaurant.menu.some(meal=>meal.categoryId===categoryId)),
    getRestaurantsWithinBudget:budget=>window.DineMatchFilters.filterRestaurants(
      requireData().restaurants,{budget}).map(result=>result.restaurant),
    getRestaurantsMatchingFilters:filters=>window.DineMatchFilters.filterRestaurants(
      requireData().restaurants,filters),
    getRestaurantById:id=>requireData().restaurants.find(restaurant=>restaurant.id===id)||null,
    getFoodCategories:()=>requireData().categories.slice(),
    getLocations:()=>requireData().locations.slice()
  };

  window.DineMatchDatabase=Object.freeze(api);
})();
