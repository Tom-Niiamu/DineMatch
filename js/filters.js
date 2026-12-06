(()=>{
  'use strict';

  const BUDGETS=[
    price=>price<30,
    price=>price>=30&&price<=60,
    price=>price>60&&price<=120,
    price=>price>120
  ];

  function getMatchingMeals(menu,categories=[],budget=null){
    const selected=new Set(categories);
    const hasBudget=budget!==null&&budget!==undefined&&budget!=='';
    const inBudget=hasBudget?BUDGETS[budget]:null;
    return (menu||[]).filter(meal=>{
      const hasPrice=typeof meal.price==='number'&&Number.isFinite(meal.price)&&meal.price>=0;
      return (!selected.size||selected.has(meal.categoryId))&&
        (!hasBudget||(hasPrice&&typeof inBudget==='function'&&inBudget(meal.price)));
    });
  }

  function matchesBudget(price,budget){
    const inBudget=BUDGETS[budget];
    return typeof price==='number'&&Number.isFinite(price)&&price>=0&&typeof inBudget==='function'&&inBudget(price);
  }

  function getMatchScore({restaurantCategories=[],selectedCategories=[],matchingMeals=[],budget=null,distance=null}={}){
    const selected=new Set(selectedCategories);
    const matchedCategories=new Set(restaurantCategories.filter(category=>selected.has(category)));
    const categoryScore=selected.size?Math.round(matchedCategories.size/selected.size*50):0;
    let budgetScore=0;
    if(budget!==null&&budget!==undefined&&budget!==''&&typeof BUDGETS[budget]==='function'){
      const prices=matchingMeals.map(meal=>meal.price)
        .filter(price=>typeof price==='number'&&Number.isFinite(price)&&matchesBudget(price,budget));
      if(prices.length){
        const bestPrice=Math.min(...prices);
        const range=[[0,30],[30,60],[60,120]][budget];
        budgetScore=range
          ?Math.round(30*Math.max(0,Math.min(1,(range[1]-bestPrice)/(range[1]-range[0]))))
          :Math.round(30*120/bestPrice);
      }
    }
    const distanceScore=distance==null?0:distance<=1?20:distance<=2.5?15:distance<=5?10:5;
    return Math.max(0,Math.min(100,categoryScore+budgetScore+distanceScore));
  }

  function filterRestaurants(restaurants,{locationId,neighbourhood,categories=[],budget,search,dataStatus}={}){
    const query=String(search||'').trim().toLocaleLowerCase();
    return (restaurants||[]).map(restaurant=>{
      let meals=getMatchingMeals(restaurant.menu,categories,budget);
      if(query){
        const restaurantText=[restaurant.name,restaurant.branch,restaurant.address,
          restaurant.location&&restaurant.location.neighbourhood].filter(Boolean).join(' ').toLocaleLowerCase();
        if(!restaurantText.includes(query)){
          meals=meals.filter(meal=>String(meal.name||'').toLocaleLowerCase().includes(query));
        }
      }
      return {restaurant,meals};
    }).filter(({restaurant,meals})=>
      (!locationId||restaurant.location.cityId===locationId)&&
      (!neighbourhood||restaurant.location.neighbourhood===neighbourhood)&&
      (!dataStatus||restaurant.dataStatus===dataStatus)&&
      meals.length>0
    );
  }

  window.DineMatchFilters=Object.freeze({getMatchingMeals,filterRestaurants,matchesBudget,getMatchScore});
})();
