<?php
// Check if this file is being included, if not, deny access
if (!defined('INCLUDED')) {
    http_response_code(403); // Set HTTP response code to 403 (Forbidden)
    exit('Access denied');
}

// Menu HTML code starts here
?>

<!-- ======= Menu Header ======= -->
  <header id="header" class="d-flex align-items-center">
	<div class="container">
	<!-- The main logo is shown in mobile version only. The centered nav-logo in nav menu is displayed in desktop view  -->
      <div class="logo d-block d-lg-none">
        <a href="./"><img src="assets/img/logo.png" alt="S S International" style="
    height: 80px;" class="img-fluid"></a>
      </div>
	  
<nav class="nav-menu d-none d-lg-block">
        <ul class="nav-inner">
          <li class="active"><a href="./">Home</a></li>
          
          <!-- Products -->
          <li class="drop-down"><a href="products.php?category=products">Products</a>
            <ul>
                <!-- Clothing & Accessories -->
              <li class="drop-down"><a href="products.php?category=clothing-accessories">Clothing & Accessories</a>
              <ul>
                  <!-- Men -->
                  <li class="drop-down"><a href="products.php?category=clothing-accessories-men">Men</a>
                  <ul>
                  <li><a href="products.php?category=clothing-accessories-men-bags">Bags</a></li>
				  <li><a href="products.php?category=clothing-accessories-men-belts">Belts</a></li> 
				  <!-- No photos yet: <li><a href="products.php?category=clothing-accessories-men-gloves">Gloves</a></li> -->
				  <li><a href="products.php?category=clothing-accessories-men-jackets">Jackets</a></li>
				  <li><a href="products.php?category=clothing-accessories-men-wallets">Wallets</a></li>
                </ul>
                </li>
                
                <!-- Women -->
				  <li class="drop-down"><a href="products.php?category=clothing-accessories-women">Women</a>
                  <ul>
                  <li><a href="products.php?category=clothing-accessories-women-bags">Bags</a></li>
				  <!-- No photos yet: <li><a href="products.php?category=clothing-accessories-women-belts">Belts</a></li> -->
				  <li><a href="products.php?category=clothing-accessories-women-clutches">Clutches</a></li>
				  <!-- No photos yet: <li><a href="products.php?category=clothing-accessories-women-gloves">Gloves</a></li> -->
				  <li><a href="products.php?category=clothing-accessories-women-jackets">Jackets</a></li>
                </ul>
                </li>
                </ul>
                </li>
                
                <!-- Leather -->
			  <li class="drop-down"><a href="products.php?category=Leather">Leather</a>
                <ul>
                    
                    <!-- Chrome tanned Leather -->
                  <li class="drop-down"><a href="products.php?category=leather-chrome-tanned">Chrome Tanned</a>
                  <ul>
                  <li><a href="products.php?category=leather-chrome-tanned-flat-leather">Flat (Non-milled) Leather</a></li>
				  <li><a href="products.php?category=leather-chrome-tanned-milled-leather">Milled Leather</a></li>
				  <li><a href="products.php?category=leather-chrome-tanned-printed-leather">Printed Leather</a></li>
                </ul>
                  </li>
                  
                  <!-- Hair-on Leather: no photos yet, hidden until added
				  <li class="drop-down"><a href="products.php?category=leather-hair-on">Hair On</a>
				  <ul>
                  <li><a href="products.php?category=leather-hair-on-natural-leather">Natural hair</a></li>
				  <li><a href="products.php?category=leather-hair-on-printed-leather">Printed hair</a></li>
                </ul>
				  </li> -->
				  
				  <!-- Vegetable Tanned Leather -->
				  <li class="drop-down"><a href="products.php?category=leather-vegetable-tanned">Vegetable Tanned</a>
				  <ul>
                  <li><a href="products.php?category=leather-vegetable-tanned-flat-leather">Flat (Non-milled) Leather</a></li>
				  <li><a href="products.php?category=leather-vegetable-tanned-milled-leather">Milled Leather</a></li>
				  <li><a href="products.php?category=leather-vegetable-tanned-printed-leather">Printed Leather</a></li>
                </ul>
				  </li>				  
                </ul>
              </li>
              <!-- Packaging -->
			  <!-- No photos yet: <li><a href="products.php?category=packaging">Packaging</a></li> -->
			  
			  <!-- Safety -->
              <!-- No photos yet: <li><a href="products.php?category=safety">Safety</a></li> -->
            </ul>
          </li>
          
          <li><a href="./#about">About</a></li>

          <li class="nav-logo"><a href="./"><img src="assets/img/logo.png" style="
    height: 80px;" alt="S S International" class="img-fluid"></a></li>

          <li><a href="./#download">Download</a></li>
          <li><a href="./#contact">Contact</a></li>
          <li class="ssi-nav-cta"><a href="#contact" class="ssi-quote-link">Request a quote</a></li>

        </ul>
      </nav><!-- End nav-menu -->

	  
    </div>
</header> <!-- End Menu Header -->