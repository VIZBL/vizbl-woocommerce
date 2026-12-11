( function ( blocks, element ) {
	blocks.registerBlockType( 'vizbl-button/buttons', {
		edit: function () {
			return element.createElement( 'div', { className: 'vizbl-button-block-placeholder', style: { border: '1px dashed #999', padding: '12px', textAlign: 'center' } }, 'Vizbl Button appear here' );
		},
		save: function () {
			return null; // rendered on the server
		},
	} );
} )( window.wp.blocks, window.wp.element );
